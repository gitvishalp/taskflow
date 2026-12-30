import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config, cookieSecure } from './config.js';
import { query, transaction } from './db.js';
import { HttpError, forbidden } from './errors.js';

const COST = config.NODE_ENV === 'test' ? 4 : 12;
const COOKIE = 'tf_refresh';
// Two tabs can refresh with the same cookie at once. Within this window that is not treated as theft.
const ROTATION_GRACE_MS = 20_000;

export const hashPassword = (plain) => bcrypt.hash(plain, COST);
const dummyHash = bcrypt.hashSync('no-such-user', COST);
/** Always runs a comparison, so response time does not reveal whether an email exists. */
export async function checkPassword(plain, hash) {
  const ok = await bcrypt.compare(plain, hash ?? dummyHash);
  return Boolean(hash) && ok;
}

export const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, role: u.role, mustChangePassword: u.must_change_password,
});

const signAccess = (u) => jwt.sign({ v: u.token_version }, config.JWT_SECRET, {
  subject: String(u.id), expiresIn: config.ACCESS_TOKEN_MINUTES * 60, algorithm: 'HS256', issuer: 'taskflow',
});

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const cookieOptions = { httpOnly: true, secure: cookieSecure, sameSite: 'strict', path: '/api/auth' };

async function issueRefresh(userId, familyId, conn) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + config.REFRESH_TOKEN_DAYS * 86_400_000);
  await query('INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    [userId, familyId, sha256(token), expires], conn);
  return { token, expires };
}

const respond = (res, user, { token, expires }) => {
  res.cookie(COOKIE, token, { ...cookieOptions, expires });
  return { accessToken: signAccess(user), user: publicUser(user) };
};

export async function startSession(res, user) {
  return respond(res, user, await issueRefresh(user.id, crypto.randomUUID()));
}

export async function refreshSession(req, res) {
  const expired = () => {
    res.clearCookie(COOKIE, cookieOptions);
    return new HttpError(401, 'Your session has ended. Please sign in again.', 'SESSION_ENDED');
  };
  const token = req.cookies?.[COOKIE];
  if (typeof token !== 'string') throw expired();

  const result = await transaction(async (conn) => {
    const [row] = await query('SELECT * FROM refresh_tokens WHERE token_hash = ? FOR UPDATE', [sha256(token)], conn);
    if (!row || row.revoked_at || row.expires_at < new Date()) return null;
    if (row.rotated_at && Date.now() - row.rotated_at.getTime() > ROTATION_GRACE_MS) {
      // A token that was already exchanged is being replayed: end that whole session.
      await query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = ?', [row.family_id], conn);
      return null;
    }
    const [user] = await query('SELECT * FROM users WHERE id = ? AND is_active', [row.user_id], conn);
    if (!user) return null;
    if (!row.rotated_at) await query('UPDATE refresh_tokens SET rotated_at = NOW() WHERE id = ?', [row.id], conn);
    return { user, refresh: await issueRefresh(user.id, row.family_id, conn) };
  });
  if (!result) throw expired();
  return respond(res, result.user, result.refresh);
}

export async function endSession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (typeof token === 'string') {
    const [row] = await query('SELECT family_id FROM refresh_tokens WHERE token_hash = ?', [sha256(token)]);
    if (row) await query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = ?', [row.family_id]);
  }
  res.clearCookie(COOKIE, cookieOptions);
}

/** Invalidates every access and refresh token the user holds. */
export async function revokeAll(userId, conn) {
  await query('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [userId], conn);
  await query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL', [userId], conn);
}

/** Resolves an access token to its user, or null. Checks the database so that deactivation is immediate. */
export async function userFromToken(token) {
  let claims;
  try {
    claims = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'], issuer: 'taskflow' });
  } catch {
    return null;
  }
  const [user] = await query('SELECT * FROM users WHERE id = ?', [Number(claims.sub)]);
  if (!user?.is_active || user.token_version !== claims.v) return null;
  return { user, expiresAt: claims.exp * 1000 };
}

export async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  const session = scheme === 'Bearer' && token ? await userFromToken(token) : null;
  if (!session) throw new HttpError(401, 'Please sign in', 'UNAUTHENTICATED');
  req.user = session.user;
  next();
}

export function requirePasswordChanged(req, res, next) {
  if (req.user.must_change_password) throw new HttpError(403, 'Choose your own password first', 'PASSWORD_CHANGE_REQUIRED');
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user.role !== 'ADMIN') throw forbidden('Only an admin can do this');
  next();
}
