import pino from 'pino';
import { config } from './config.js';

export const logger = pino({
  level: config.NODE_ENV === 'test' ? 'error' : config.LOG_LEVEL,
  redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
});

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const notFound = (what) => new HttpError(404, `${what} not found`);
export const forbidden = (message = 'You do not have access to this') => new HttpError(403, message);

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  // Raised by the body parser: bad JSON, body too large
  if (err.expose && err.status < 500) return res.status(err.status).json({ error: 'The request could not be read' });
  (req.log ?? logger).error({ err }, 'Unhandled error');
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
}
