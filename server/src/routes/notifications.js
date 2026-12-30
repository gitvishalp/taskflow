import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { listNotifications } from '../realtime.js';
import { id, parse } from '../validate.js';

export const notificationRoutes = Router();

notificationRoutes.get('/', async (req, res) => {
  const { before } = parse(z.object({ before: z.coerce.number().int().positive().optional() }), req.query);
  const [notifications, [{ unread }]] = await Promise.all([
    listNotifications(req.user.id, before, 30),
    query('SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = FALSE', [req.user.id]),
  ]);
  res.json({ notifications, unread });
});

notificationRoutes.post('/read-all', async (req, res) => {
  await query('UPDATE notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE', [req.user.id]);
  res.status(204).end();
});

notificationRoutes.post('/:id/read', async (req, res) => {
  await query('UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?', [parse(id, req.params.id), req.user.id]);
  res.status(204).end();
});
