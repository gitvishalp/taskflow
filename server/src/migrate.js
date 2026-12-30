import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { config, serverRoot } from './config.js';
import { connectionOptions } from './db.js';

/** Creates the database if needed and applies any migrations not applied yet. */
export async function migrate(log = console.log) {
  const conn = await mysql.createConnection({ ...connectionOptions, multipleStatements: true });
  try {
    const [found] = await conn.query('SELECT 1 FROM information_schema.schemata WHERE schema_name = ?', [config.DB_NAME]);
    if (!found.length) {
      await conn.query(`CREATE DATABASE \`${config.DB_NAME}\` CHARACTER SET utf8mb4`);
      log(`Created database ${config.DB_NAME}`);
    }
    await conn.query(`USE \`${config.DB_NAME}\``);
    // Only one instance migrates at a time.
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 30) AS ok', [`migrate_${config.DB_NAME}`.slice(0, 64)]);
    if (lock.ok !== 1) throw new Error('Another process is running migrations');

    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(190) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    const [done] = await conn.query('SELECT name FROM schema_migrations');
    const applied = new Set(done.map((r) => r.name));
    const dir = path.join(serverRoot, 'migrations');
    for (const file of (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (applied.has(file)) continue;
      await conn.query(await fs.readFile(path.join(dir, file), 'utf8'));
      await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
      log(`Applied ${file}`);
    }
  } finally {
    await conn.end();
  }
}
