import mysql from 'mysql2/promise';
import { config } from './config.js';

export const connectionOptions = {
  host: config.DB_HOST,
  port: config.DB_PORT,
  user: config.DB_USER,
  password: config.DB_PASSWORD,
  charset: 'utf8mb4',
  timezone: 'Z',
};

export const pool = mysql.createPool({
  ...connectionOptions,
  database: config.DB_NAME,
  connectionLimit: config.DB_POOL_SIZE,
  decimalNumbers: true,
  typeCast(field, next) {
    if (field.type === 'TINY' && field.length === 1) return field.string() === '1';
    return next();
  },
});
// All dates are stored in UTC, whatever the MySQL server's own time zone is.
pool.pool.on('connection', (c) => c.query("SET time_zone = '+00:00'"));

/** Runs a query on the pool, or on a transaction's connection when one is given. */
export async function query(sql, params = [], conn = pool) {
  const [rows] = await conn.query(sql, params);
  return rows;
}

export async function transaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}
