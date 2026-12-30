// Creates server/.env with random secrets the first time. Never touches an existing one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, '.env');
if (!fs.existsSync(target)) {
  const text = fs.readFileSync(path.join(root, '.env.example'), 'utf8')
    .replace(/^JWT_SECRET=\r?$/m, `JWT_SECRET=${crypto.randomBytes(48).toString('base64url')}`)
    .replace(/^ADMIN_PASSWORD=\r?$/m, `ADMIN_PASSWORD=${crypto.randomBytes(12).toString('base64url')}7a`);
  fs.writeFileSync(target, text, { mode: 0o600 });
  console.log('Created server/.env with a random JWT secret and admin password.');
}
