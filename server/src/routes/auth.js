import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  authenticate, checkPassword, endSession, hashPassword, publicUser, refreshSession, revokeAll, startSession,
} from '../auth.js';
import { query, transaction } from '../db.js';
import { HttpError } from '../errors.js';
import { disconnectUser } from '../realtime.js';
import { email, parse, password } from '../validate.js';

const limiter = (limit, keyGenerator) => rateLimit({
  windowMs: 15 * 60_000, limit, keyGenerator, skipSuccessfulRequests: true,
  standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait 15 minutes and try again.', code: 'RATE_LIMITED' },
});
const perAccount = limiter(10, (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email ?? '').trim().toLowerCase()}`);
const perAddress = limiter(100, (req) => ipKeyGenerator(req.ip));
const perUser = limiter(10, (req) => `user:${req.user.id}`);

export const authRoutes = Router();

authRoutes.post('/login', perAddress, perAccount, async (req, res) => {
  const body = parse(z.object({ email, password: z.string().min(1).max(200) }), req.body);
  const [user] = await query('SELECT * FROM users WHERE email = ?', [body.email]);
  const ok = await checkPassword(body.password, user?.password_hash);
  if (!ok) throw new HttpError(401, 'Email or password is incorrect', 'BAD_CREDENTIALS');
  if (!user.is_active) throw new HttpError(403, 'This account is deactivated. Contact your admin.', 'DEACTIVATED');
  await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  res.json(await startSession(res, user));
});

authRoutes.post('/refresh', async (req, res) => res.json(await refreshSession(req, res)));

authRoutes.post('/logout', async (req, res) => {
  await endSession(req, res);
  res.status(204).end();
});

authRoutes.get('/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

authRoutes.post('/change-password', authenticate, perUser, async (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().min(1).max(200), newPassword: password }), req.body);
  if (!(await checkPassword(body.currentPassword, req.user.password_hash))) {
    throw new HttpError(400, 'Your current password is incorrect');
  }
  if (body.currentPassword === body.newPassword) throw new HttpError(400, 'Choose a password you are not using now');
  const hash = await hashPassword(body.newPassword);
  const user = await transaction(async (conn) => {
    await query('UPDATE users SET password_hash = ?, must_change_password = FALSE WHERE id = ?', [hash, req.user.id], conn);
    await revokeAll(req.user.id, conn); // signs out every other device
    return (await query('SELECT * FROM users WHERE id = ?', [req.user.id], conn))[0];
  });
  disconnectUser(user.id);
  res.json(await startSession(res, user));
});
