import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth.js';
import { query } from '../db.js';
import { parse } from '../validate.js';
import { TASK_SELECT } from './tasks.js';

export const dashboardRoutes = Router();

const OPEN = "t.status IN ('PENDING', 'IN_PROGRESS')";
const TREND_DAYS = 14;
// The viewer's UTC offset, so that "today" means their day.
const tzSchema = z.object({ tz: z.string().regex(/^[+-](0\d|1[0-3]):[0-5]\d$/).default('+00:00') });

/** Headline counts for one doer, or for everyone when userId is null. */
async function overview(userId, tz) {
  const mine = userId ? 'AND t.assigned_to = ?' : '';
  const p = userId ? [userId] : [];
  const offsetMs = (tz[0] === '-' ? -1 : 1) * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(4))) * 60_000;
  const localMidnight = Math.floor((Date.now() + offsetMs) / 86_400_000) * 86_400_000;
  const since = new Date(localMidnight - (TREND_DAYS - 1) * 86_400_000 - offsetMs);

  const [[counts], priorities, days, upcoming] = await Promise.all([
    query(`SELECT COUNT(*) AS total,
        COALESCE(SUM(t.status = 'PENDING'), 0) AS pending,
        COALESCE(SUM(t.status = 'IN_PROGRESS'), 0) AS inProgress,
        COALESCE(SUM(t.status = 'COMPLETED'), 0) AS completed,
        COALESCE(SUM(${OPEN} AND t.deadline < NOW()), 0) AS overdue,
        COALESCE(SUM(${OPEN} AND t.deadline BETWEEN NOW() AND NOW() + INTERVAL 7 DAY), 0) AS dueSoon,
        COALESCE(SUM(t.status = 'COMPLETED' AND t.completed_at <= t.deadline), 0) AS onTime
      FROM tasks t WHERE TRUE ${mine}`, p),
    query(`SELECT t.priority, COUNT(*) AS count FROM tasks t WHERE ${OPEN} ${mine} GROUP BY t.priority`, p),
    query(`SELECT DATE_FORMAT(CONVERT_TZ(t.completed_at, '+00:00', ?), '%Y-%m-%d') AS day, COUNT(*) AS count
      FROM tasks t WHERE t.completed_at >= ? ${mine} GROUP BY day`, [tz, since, ...p]),
    query(`${TASK_SELECT} WHERE ${OPEN} ${mine} ORDER BY t.deadline, t.id LIMIT 8`, p),
  ]);
  const perDay = new Map(days.map((d) => [d.day, d.count]));
  const trend = Array.from({ length: TREND_DAYS }, (_, i) => {
    const day = new Date(localMidnight - (TREND_DAYS - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, count: perDay.get(day) ?? 0 };
  });
  return { counts, priorities, trend, upcoming };
}

dashboardRoutes.get('/me', async (req, res) => {
  res.json(await overview(req.user.id, parse(tzSchema, req.query).tz));
});

dashboardRoutes.get('/admin', requireAdmin, async (req, res) => {
  const [data, doers, activity] = await Promise.all([
    overview(null, parse(tzSchema, req.query).tz),
    query(`SELECT u.id, u.name, COUNT(t.id) AS total,
        COALESCE(SUM(t.status = 'PENDING'), 0) AS pending,
        COALESCE(SUM(t.status = 'IN_PROGRESS'), 0) AS inProgress,
        COALESCE(SUM(t.status = 'COMPLETED'), 0) AS completed,
        COALESCE(SUM(${OPEN} AND t.deadline < NOW()), 0) AS overdue
      FROM users u LEFT JOIN tasks t ON t.assigned_to = u.id
      WHERE u.role = 'USER' AND u.is_active GROUP BY u.id ORDER BY overdue DESC, total DESC, u.name`),
    query(`SELECT l.id, l.message, l.created_at AS createdAt, u.name AS actorName, t.id AS taskId, t.title
      FROM task_activity l JOIN users u ON u.id = l.actor_id JOIN tasks t ON t.id = l.task_id
      ORDER BY l.id DESC LIMIT 10`),
  ]);
  res.json({ ...data, doers, activity });
});

dashboardRoutes.get('/performance', requireAdmin, async (req, res) => {
  const { days } = parse(z.object({ days: z.enum(['7', '30', '90', 'all']).default('30') }), req.query);
  const since = days === 'all' ? new Date(0) : new Date(Date.now() - Number(days) * 86_400_000);
  // Completed work is counted by when it was finished. Open and overdue are as of now.
  const doers = await query(`
    SELECT u.id, u.name, u.is_active AS isActive,
      COALESCE(SUM(t.status = 'COMPLETED'), 0) AS completed,
      COALESCE(SUM(t.status = 'COMPLETED' AND t.completed_at <= t.deadline), 0) AS onTime,
      COALESCE(SUM(t.status = 'COMPLETED' AND t.completed_at > t.deadline), 0) AS late,
      AVG(IF(t.status = 'COMPLETED', TIMESTAMPDIFF(MINUTE, t.created_at, t.completed_at) / 60, NULL)) AS avgHours,
      COALESCE(SUM(${OPEN}), 0) AS open,
      COALESCE(SUM(${OPEN} AND t.deadline < NOW()), 0) AS overdue
    FROM users u LEFT JOIN tasks t ON t.assigned_to = u.id AND (${OPEN} OR t.completed_at >= ?)
    WHERE u.role = 'USER' GROUP BY u.id
    HAVING u.is_active OR completed > 0
    ORDER BY completed DESC, onTime DESC, overdue, u.name`, [since]);
  res.json({ doers });
});
