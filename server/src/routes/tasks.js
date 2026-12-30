import { Router } from 'express';
import { z } from 'zod';
import { query, transaction } from '../db.js';
import { HttpError, forbidden, notFound } from '../errors.js';
import { createNotifications, pushNotifications, taskChanged } from '../realtime.js';
import { PRIORITIES, STATUSES, TASK_TYPES, id, parse } from '../validate.js';

export const taskRoutes = Router();

const STATUS_LABEL = { PENDING: 'Pending', IN_PROGRESS: 'In progress', COMPLETED: 'Completed' };

export const TASK_SELECT = `
  SELECT t.id, t.title, t.description, t.type, t.priority, t.status, t.deadline,
    t.completed_at AS completedAt, t.created_at AS createdAt, t.updated_at AS updatedAt,
    t.created_by AS createdBy, c.name AS creatorName, t.assigned_to AS assignedTo, a.name AS assigneeName,
    (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) AS commentCount
  FROM tasks t JOIN users c ON c.id = t.created_by JOIN users a ON a.id = t.assigned_to`;

const isAdmin = (user) => user.role === 'ADMIN';
const canEdit = (user, t) => isAdmin(user) || t.created_by === user.id;

/** Loads a task the user may see. Others get "not found", so ids reveal nothing. */
async function findTask(user, taskId, conn, lock = '') {
  const [t] = await query(`SELECT * FROM tasks WHERE id = ? ${lock}`, [parse(id, taskId)], conn);
  if (!t || !(canEdit(user, t) || t.assigned_to === user.id)) throw notFound('Task');
  return t;
}

async function requireAssignable(ids, conn) {
  const rows = await query("SELECT id FROM users WHERE id IN (?) AND role = 'USER' AND is_active LOCK IN SHARE MODE", [ids], conn);
  if (rows.length !== ids.length) throw new HttpError(400, 'Pick an active doer to assign this to');
}

const logActivity = (conn, taskId, actorId, message) =>
  query('INSERT INTO task_activity (task_id, actor_id, message) VALUES (?, ?, ?)', [taskId, actorId, message.slice(0, 400)], conn);

taskRoutes.get('/', async (req, res) => {
  const q = parse(z.object({
    scope: z.enum(['assigned', 'created', 'all']).default('assigned'),
    status: z.enum(STATUSES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    type: z.enum(TASK_TYPES).optional(),
    assignee: id.optional(),
    overdue: z.enum(['1']).optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  }), req.query);

  const where = [];
  const params = [];
  const add = (sql, ...values) => { where.push(sql); params.push(...values); };
  if (q.scope === 'all') {
    if (!isAdmin(req.user)) throw forbidden('Only an admin can see all tasks');
  } else if (q.scope === 'created') add('t.created_by = ? AND t.assigned_to <> ?', req.user.id, req.user.id);
  else add('t.assigned_to = ?', req.user.id);
  if (q.status) add('t.status = ?', q.status);
  if (q.priority) add('t.priority = ?', q.priority);
  if (q.type) add('t.type = ?', q.type);
  if (q.assignee) add('t.assigned_to = ?', q.assignee);
  if (q.overdue) add("t.status IN ('PENDING', 'IN_PROGRESS') AND t.deadline < NOW()");
  if (q.q) add('t.title LIKE ?', `%${q.q.replace(/[\\%_]/g, '\\$&')}%`);
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = q.status === 'COMPLETED' ? 't.completed_at DESC, t.id DESC' : 't.deadline, t.id';

  const [tasks, [{ total }]] = await Promise.all([
    query(`${TASK_SELECT} ${filter} ORDER BY ${order} LIMIT ? OFFSET ?`, [...params, q.limit, (q.page - 1) * q.limit]),
    query(`SELECT COUNT(*) AS total FROM tasks t ${filter}`, params),
  ]);
  res.json({ tasks, total, page: q.page, hasMore: q.page * q.limit < total });
});

const fields = {
  title: z.string().trim().min(3, 'Use at least 3 characters').max(160),
  description: z.string().trim().max(5000),
  type: z.enum(TASK_TYPES),
  priority: z.enum(PRIORITIES),
  deadline: z.iso.datetime({ offset: true, error: 'Pick a date and time' }).transform((v) => new Date(v)),
};

/** Creates one task per assignee, so each person's progress is tracked separately. */
taskRoutes.post('/', async (req, res) => {
  const body = parse(z.object({
    ...fields,
    description: fields.description.default(''),
    deadline: fields.deadline.refine((d) => d > new Date(), 'Must be in the future'),
    assigneeIds: z.array(id).min(1, 'Pick at least one person').max(50).transform((v) => [...new Set(v)]),
  }), req.body);

  const { ids, notifications } = await transaction(async (conn) => {
    await requireAssignable(body.assigneeIds, conn);
    const out = { ids: [], notifications: [] };
    for (const assignee of body.assigneeIds) {
      const { insertId } = await query(
        `INSERT INTO tasks (title, description, type, priority, deadline, created_by, assigned_to) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [body.title, body.description, body.type, body.priority, body.deadline, req.user.id, assignee], conn);
      out.ids.push(insertId);
      await logActivity(conn, insertId, req.user.id, 'created this task');
      out.notifications.push(...await createNotifications(conn, {
        recipients: [assignee], actorId: req.user.id, taskId: insertId, type: 'TASK_ASSIGNED',
        message: `${req.user.name} assigned you "${body.title}"`,
      }));
    }
    return out;
  });
  await pushNotifications(notifications);
  taskChanged(null, [req.user.id, ...body.assigneeIds]);
  res.status(201).json({ ids });
});

taskRoutes.get('/:id', async (req, res) => {
  const t = await findTask(req.user, req.params.id);
  const [[task], comments, activity] = await Promise.all([
    query(`${TASK_SELECT} WHERE t.id = ?`, [t.id]),
    query(`SELECT c.id, c.body, c.created_at AS createdAt, c.user_id AS userId, u.name AS userName
      FROM task_comments c JOIN users u ON u.id = c.user_id WHERE c.task_id = ? ORDER BY c.id DESC LIMIT 200`, [t.id]),
    query(`SELECT l.id, l.message, l.created_at AS createdAt, u.name AS actorName
      FROM task_activity l JOIN users u ON u.id = l.actor_id WHERE l.task_id = ? ORDER BY l.id DESC LIMIT 50`, [t.id]),
  ]);
  if (!task) throw notFound('Task');
  res.json({ task: { ...task, canEdit: canEdit(req.user, t) }, comments: comments.reverse(), activity });
});

taskRoutes.patch('/:id', async (req, res) => {
  const body = parse(z.object({ ...fields, assignedTo: id }).partial(), req.body);
  const result = await transaction(async (conn) => {
    const t = await findTask(req.user, req.params.id, conn, 'FOR UPDATE');
    if (!canEdit(req.user, t)) throw forbidden('Only the person who created this task, or an admin, can edit it');

    const changed = ['title', 'description', 'type', 'priority', 'deadline']
      .filter((k) => body[k] !== undefined && (k === 'deadline' ? +body[k] !== +t[k] : body[k] !== t[k]));
    const reassigned = body.assignedTo !== undefined && body.assignedTo !== t.assigned_to;
    if (!changed.length && !reassigned) return null;
    if (reassigned) await requireAssignable([body.assignedTo], conn);

    const values = Object.fromEntries(changed.map((k) => [k, body[k]]));
    if (reassigned) values.assigned_to = body.assignedTo;
    await query('UPDATE tasks SET ? WHERE id = ?', [values, t.id], conn);

    const title = body.title ?? t.title;
    const assignee = reassigned ? body.assignedTo : t.assigned_to;
    const base = { actorId: req.user.id, taskId: t.id };
    const notifications = [];
    if (changed.length) {
      await logActivity(conn, t.id, req.user.id, `changed the ${changed.join(', ')}`);
      notifications.push(...await createNotifications(conn, {
        ...base, type: 'TASK_UPDATED',
        recipients: [t.created_by, assignee].filter((u) => !(reassigned && u === assignee)),
        message: `${req.user.name} changed the ${changed.join(', ')} of "${title}"`,
      }));
    }
    if (reassigned) {
      const [person] = await query('SELECT name FROM users WHERE id = ?', [assignee], conn);
      await logActivity(conn, t.id, req.user.id, `reassigned this to ${person.name}`);
      notifications.push(
        ...await createNotifications(conn, {
          ...base, type: 'TASK_ASSIGNED', recipients: [assignee], message: `${req.user.name} assigned you "${title}"`,
        }),
        // No link for the previous assignee: they can no longer open the task.
        ...await createNotifications(conn, {
          ...base, taskId: t.created_by === t.assigned_to ? t.id : null, type: 'TASK_REMOVED',
          recipients: [t.assigned_to], message: `${req.user.name} moved "${title}" to ${person.name}`,
        }),
      );
      if (t.created_by !== t.assigned_to && t.created_by !== assignee) {
        notifications.push(...await createNotifications(conn, {
          ...base, type: 'TASK_UPDATED', recipients: [t.created_by], message: `${req.user.name} moved "${title}" to ${person.name}`,
        }));
      }
    }
    return { notifications, taskId: t.id, people: [t.created_by, t.assigned_to, assignee] };
  });
  if (result) {
    await pushNotifications(result.notifications);
    taskChanged(result.taskId, result.people);
  }
  res.status(204).end();
});

taskRoutes.patch('/:id/status', async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(STATUSES) }), req.body);
  const result = await transaction(async (conn) => {
    const t = await findTask(req.user, req.params.id, conn, 'FOR UPDATE');
    if (t.status === status) return null;
    await query('UPDATE tasks SET status = ?, completed_at = ? WHERE id = ?',
      [status, status === 'COMPLETED' ? new Date() : null, t.id], conn);
    await logActivity(conn, t.id, req.user.id, `moved this from ${STATUS_LABEL[t.status]} to ${STATUS_LABEL[status]}`);
    const notifications = await createNotifications(conn, {
      recipients: [t.created_by, t.assigned_to], actorId: req.user.id, taskId: t.id, type: 'STATUS_CHANGED',
      message: `${req.user.name} moved "${t.title}" to ${STATUS_LABEL[status]}`,
    });
    return { notifications, taskId: t.id, people: [t.created_by, t.assigned_to] };
  });
  if (result) {
    await pushNotifications(result.notifications);
    taskChanged(result.taskId, result.people);
  }
  res.status(204).end();
});

taskRoutes.post('/:id/comments', async (req, res) => {
  const { body } = parse(z.object({ body: z.string().trim().min(1, 'Write something first').max(2000) }), req.body);
  const result = await transaction(async (conn) => {
    const t = await findTask(req.user, req.params.id, conn, 'FOR SHARE');
    const { insertId } = await query('INSERT INTO task_comments (task_id, user_id, body) VALUES (?, ?, ?)',
      [t.id, req.user.id, body], conn);
    // Admins who joined the conversation also hear about replies.
    const admins = await query(`SELECT DISTINCT c.user_id AS id FROM task_comments c JOIN users u ON u.id = c.user_id
      WHERE c.task_id = ? AND u.role = 'ADMIN' AND u.is_active`, [t.id], conn);
    const notifications = await createNotifications(conn, {
      recipients: [t.created_by, t.assigned_to, ...admins.map((a) => a.id)],
      actorId: req.user.id, taskId: t.id, type: 'COMMENT_ADDED',
      message: `${req.user.name} commented on "${t.title}"`,
    });
    return { id: insertId, notifications, taskId: t.id, people: [t.created_by, t.assigned_to] };
  });
  await pushNotifications(result.notifications);
  taskChanged(result.taskId, result.people);
  res.status(201).json({ id: result.id });
});

taskRoutes.delete('/:id', async (req, res) => {
  const result = await transaction(async (conn) => {
    const t = await findTask(req.user, req.params.id, conn, 'FOR UPDATE');
    if (!canEdit(req.user, t)) throw forbidden('Only the person who created this task, or an admin, can delete it');
    await query('DELETE FROM tasks WHERE id = ?', [t.id], conn);
    const notifications = await createNotifications(conn, {
      recipients: [t.created_by, t.assigned_to], actorId: req.user.id, taskId: null, type: 'TASK_REMOVED',
      message: `${req.user.name} deleted "${t.title}"`,
    });
    return { notifications, taskId: t.id, people: [t.created_by, t.assigned_to] };
  });
  await pushNotifications(result.notifications);
  taskChanged(result.taskId, result.people);
  res.status(204).end();
});
