import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { authenticate, requirePasswordChanged } from './auth.js';
import { config, cookieSecure, isProduction, serverRoot } from './config.js';
import { query } from './db.js';
import { errorHandler, logger, notFound } from './errors.js';
import { authRoutes } from './routes/auth.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { notificationRoutes } from './routes/notifications.js';
import { taskRoutes } from './routes/tasks.js';
import { userRoutes } from './routes/users.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(helmet({
    // On plain HTTP (a LAN install) forcing HTTPS would stop the page loading.
    strictTransportSecurity: cookieSecure,
    contentSecurityPolicy: { directives: cookieSecure ? {} : { upgradeInsecureRequests: null } },
  }));
  app.use(compression());
  app.use(pinoHttp({
    logger,
    autoLogging: { ignore: (req) => !req.url.startsWith('/api') || req.url === '/api/health' },
    customLogLevel: (req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    serializers: { req: (r) => ({ id: r.id, method: r.method, url: r.url }), res: (r) => ({ statusCode: r.statusCode }) },
  }));

  const api = express.Router();
  api.get('/health', async (req, res) => {
    await query('SELECT 1');
    res.json({ ok: true });
  });
  if (config.NODE_ENV !== 'test') {
    api.use(rateLimit({
      windowMs: 60_000, limit: 1000, standardHeaders: 'draft-8', legacyHeaders: false,
      message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMITED' },
    }));
  }
  api.use(express.json({ limit: '100kb' }), cookieParser());
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use('/auth', authRoutes);
  api.use(authenticate, requirePasswordChanged);
  api.use('/users', userRoutes);
  api.use('/tasks', taskRoutes);
  api.use('/notifications', notificationRoutes);
  api.use('/dashboard', dashboardRoutes);
  api.use(() => { throw notFound('Page'); });
  app.use('/api', api);

  // In production this server also serves the built React app.
  const dist = path.resolve(serverRoot, '../client/dist');
  if (isProduction && fs.existsSync(dist)) {
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(dist));
    app.get('/{*path}', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
