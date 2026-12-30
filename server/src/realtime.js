import { Server } from 'socket.io';
import { userFromToken } from './auth.js';
import { query } from './db.js';

let io;

/** Each user has a private room, so an event only reaches the people it concerns. */
export function attachRealtime(httpServer) {
  io = new Server(httpServer, { serveClient: false });
  io.use(async (socket, next) => {
    try {
      const session = await userFromToken(String(socket.handshake.auth?.token ?? ''));
      if (!session || session.user.must_change_password) return next(new Error('UNAUTHENTICATED'));
      socket.data = { userId: session.user.id, role: session.user.role, expiresAt: session.expiresAt };
      next();
    } catch (err) {
      next(err);
    }
  });
  io.on('connection', (socket) => {
    const { userId, role, expiresAt } = socket.data;
    socket.join(`user:${userId}`);
    if (role === 'ADMIN') socket.join('admins');
    // A socket lives no longer than its token. The client reconnects with a fresh one.
    const timer = setTimeout(() => socket.disconnect(true), expiresAt - Date.now());
    socket.on('disconnect', () => clearTimeout(timer));
  });
  return io;
}

export const disconnectUser = (userId) => io?.in(`user:${userId}`).disconnectSockets(true);

/** Tells the task's people, and admins, to refresh what they are looking at. */
export function taskChanged(taskId, userIds) {
  io?.to([...new Set(userIds)].map((u) => `user:${u}`)).to('admins').emit('tasks:changed', { taskId });
}

const NOTIFICATION_COLUMNS = `n.id, n.type, n.message, n.is_read AS isRead, n.task_id AS taskId,
  n.created_at AS createdAt, a.name AS actorName`;

export const listNotifications = (userId, before, limit) => query(
  `SELECT ${NOTIFICATION_COLUMNS} FROM notifications n JOIN users a ON a.id = n.actor_id
   WHERE n.user_id = ? ${before ? 'AND n.id < ?' : ''} ORDER BY n.id DESC LIMIT ?`,
  before ? [userId, before, limit] : [userId, limit],
);

/**
 * Stores one notification per recipient inside the caller's transaction, leaving out the person who acted.
 * Returns the ids; pass them to pushNotifications once the transaction has committed.
 */
export async function createNotifications(conn, { recipients, actorId, taskId, type, message }) {
  const ids = [];
  for (const userId of new Set(recipients)) {
    if (userId === actorId) continue;
    const r = await query('INSERT INTO notifications (user_id, actor_id, task_id, type, message) VALUES (?, ?, ?, ?, ?)',
      [userId, actorId, taskId, type, message.slice(0, 400)], conn);
    ids.push(r.insertId);
  }
  return ids;
}

export async function pushNotifications(ids) {
  if (!ids.length || !io) return;
  const rows = await query(
    `SELECT n.user_id AS userId, ${NOTIFICATION_COLUMNS} FROM notifications n
     JOIN users a ON a.id = n.actor_id WHERE n.id IN (?)`, [ids]);
  for (const { userId, ...notification } of rows) io.to(`user:${userId}`).emit('notification', notification);
}
