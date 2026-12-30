import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { pool, query } from './db.js';
import { migrate } from './migrate.js';
import { hashPassword } from './auth.js';
import { email, password } from './validate.js';

/** Creates the first administrator. Does nothing once an admin exists. */
export async function ensureAdmin(env = process.env, log = console.log) {
  const [admin] = await query("SELECT email FROM users WHERE role = 'ADMIN' LIMIT 1");
  if (admin) return log(`Admin already exists: ${admin.email}`);
  const address = email.safeParse(env.ADMIN_EMAIL);
  if (!address.success) throw new Error('ADMIN_EMAIL in server/.env is not a valid email');
  const secret = password.safeParse(env.ADMIN_PASSWORD);
  if (!secret.success) throw new Error(`ADMIN_PASSWORD in server/.env: ${secret.error.issues[0].message}`);
  await query("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'ADMIN')", [
    env.ADMIN_NAME || 'Administrator', address.data, await hashPassword(secret.data),
  ]);
  log(`Created admin ${address.data}. The password is ADMIN_PASSWORD in server/.env.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await migrate();
    await ensureAdmin();
    console.log('Setup complete.');
  } catch (err) {
    if (err.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error(`MySQL refused the login for "${config.DB_USER}". Set DB_USER and DB_PASSWORD in server/.env, then run npm run setup again.`);
    } else if (err.code === 'ECONNREFUSED') {
      console.error(`No MySQL server at ${config.DB_HOST}:${config.DB_PORT}. Start it, or fix DB_HOST and DB_PORT in server/.env.`);
    } else console.error(err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
