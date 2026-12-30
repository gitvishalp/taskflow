import http from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { pool, query } from './db.js';
import { logger } from './errors.js';
import { attachRealtime } from './realtime.js';

try {
  await query('SELECT 1 FROM users LIMIT 1');
} catch (err) {
  logger.fatal({ code: err.code, reason: err.message }, 'The database is not ready. Check server/.env, then run `npm run setup`.');
  process.exit(1);
}

const server = http.createServer(createApp());
const io = attachRealtime(server);
server.on('error', (err) => {
  logger.fatal({ code: err.code }, `Could not listen on port ${config.PORT}`);
  process.exit(1);
});
server.listen(config.PORT, () => logger.info(`TaskFlow API on http://localhost:${config.PORT}`));

const cleanup = setInterval(() => {
  query('DELETE FROM refresh_tokens WHERE expires_at < NOW()').catch((err) => logger.error({ err }, 'Token cleanup failed'));
}, 3_600_000);

function shutdown() {
  clearInterval(cleanup);
  setTimeout(() => process.exit(1), 10_000).unref();
  // Also closes the HTTP server, after requests in progress have finished.
  io.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
