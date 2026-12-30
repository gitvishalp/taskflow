import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

export const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });

const int = (fallback, min = 0) => z.coerce.number().int().min(min).default(fallback);
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(4000),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: int(3306, 1),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().regex(/^\w+$/, 'may contain only letters, digits and _').default('taskflow'),
  DB_POOL_SIZE: int(20, 1),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  ACCESS_TOKEN_MINUTES: int(15, 1),
  REFRESH_TOKEN_DAYS: int(7, 1),
  TRUST_PROXY: int(0),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  LOG_LEVEL: z.string().default('info'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid configuration in server/.env (run `npm run setup` to create it):');
  for (const i of parsed.error.issues) console.error(`  ${i.path.join('.')}: ${i.message}`);
  process.exit(1);
}

export const config = parsed.data;
export const isProduction = config.NODE_ENV === 'production';
export const cookieSecure = config.COOKIE_SECURE ? config.COOKIE_SECURE === 'true' : isProduction;
