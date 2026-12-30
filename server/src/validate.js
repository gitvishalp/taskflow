import { z } from 'zod';
import { HttpError } from './errors.js';

export const STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED'];
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
// Stored as text, so a new type only needs adding here and in client/src/lib.js.
export const TASK_TYPES = ['GENERAL', 'DEVELOPMENT', 'DESIGN', 'RESEARCH', 'DOCUMENTATION', 'MEETING', 'SUPPORT', 'MAINTENANCE'];

export const id = z.coerce.number().int().positive().max(4294967295);
export const email = z.string().trim().toLowerCase().max(190).pipe(z.email('Enter a valid email'));
export const password = z.string()
  .min(8, 'Use at least 8 characters')
  .refine((v) => Buffer.byteLength(v) <= 72, 'Use at most 72 characters') // bcrypt ignores the rest
  .refine((v) => /[a-z]/i.test(v) && /\d/.test(v), 'Include at least one letter and one number');

export function parse(schema, value) {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const { path, message } = r.error.issues[0];
  throw new HttpError(400, path.length ? `${path[0]}: ${message}` : message, 'VALIDATION');
}
