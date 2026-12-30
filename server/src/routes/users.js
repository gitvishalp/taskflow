import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, requireAdmin, revokeAll } from '../auth.js';
import { query, transaction } from '../db.js';
import { HttpError, notFound } from '../errors.js';
import { disconnectUser } from '../realtime.js';
import { email, id, parse, password } from '../validate.js';

export const userRoutes = Router();
const name = z.string().trim().min(2, 'Enter a name').max(100);

/** Active doers anyone can assign work to. Names only: emails stay with admins. */
userRoutes.get('/assignable', async (req, res) => {
  res.json({ users: await query("SELECT id, name FROM users WHERE role = 'USER' AND is_active ORDER BY name") });
});

userRoutes.use(requireAdmin);

userRoutes.get('/', async (req, res) => {
  res.json({
    users: await query(`
      SELECT u.id, u.name, u.email, u.is_active AS isActive, u.last_login_at AS lastLoginAt, u.created_at AS createdAt,
        COALESCE(SUM(t.status = 'PENDING'), 0) AS pending,
        COALESCE(SUM(t.status = 'IN_PROGRESS'), 0) AS inProgress,
        COALESCE(SUM(t.status = 'COMPLETED'), 0) AS completed
      FROM users u LEFT JOIN tasks t ON t.assigned_to = u.id
      WHERE u.role = 'USER' GROUP BY u.id ORDER BY u.is_active DESC, u.name`),
  });
});

const duplicate = (err) => {
  if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Someone already uses this email');
  throw err;
};

userRoutes.post('/', async (req, res) => {
  const body = parse(z.object({ name, email, password }), req.body);
  const r = await query(
    "INSERT INTO users (name, email, password_hash, role, must_change_password) VALUES (?, ?, ?, 'USER', TRUE)",
    [body.name, body.email, await hashPassword(body.password)],
  ).catch(duplicate);
  res.status(201).json({ id: r.insertId });
});

const findDoer = async (value) => {
  const [user] = await query("SELECT * FROM users WHERE id = ? AND role = 'USER'", [parse(id, value)]);
  if (!user) throw notFound('Doer');
  return user;
};

userRoutes.patch('/:id', async (req, res) => {
  const user = await findDoer(req.params.id);
  const body = parse(z.object({ name, email, isActive: z.boolean() }).partial(), req.body);
  await transaction(async (conn) => {
    await query('UPDATE users SET name = ?, email = ?, is_active = ? WHERE id = ?',
      [body.name ?? user.name, body.email ?? user.email, body.isActive ?? user.is_active, user.id], conn).catch(duplicate);
    if (body.isActive === false) await revokeAll(user.id, conn);
  });
  if (body.isActive === false) disconnectUser(user.id);
  res.status(204).end();
});

userRoutes.post('/:id/reset-password', async (req, res) => {
  const user = await findDoer(req.params.id);
  const body = parse(z.object({ password }), req.body);
  const hash = await hashPassword(body.password);
  await transaction(async (conn) => {
    await query('UPDATE users SET password_hash = ?, must_change_password = TRUE WHERE id = ?', [hash, user.id], conn);
    await revokeAll(user.id, conn);
  });
  disconnectUser(user.id);
  res.status(204).end();
});
