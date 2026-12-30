// Runs against a real MySQL server, in its own database (<DB_NAME>_test), which is dropped and rebuilt each run.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256';
await import('dotenv').then((d) => d.config({ path: new URL('../.env', import.meta.url), quiet: true }));
process.env.DB_USER ??= 'root';
process.env.DB_NAME = `${(process.env.DB_NAME || 'taskflow').replace(/_test$/, '')}_test`;

const { default: mysql } = await import('mysql2/promise');
const { connectionOptions, pool, query } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { ensureAdmin } = await import('../src/setup.js');
const { createApp } = await import('../src/app.js');
const { attachRealtime } = await import('../src/realtime.js');

let base; let io; let admin; let asha; let ben; let cara;
const PASS = 'Password1';

async function call(who, method, path, body, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(who?.token && { Authorization: `Bearer ${who.token}` }), ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
async function login(email, password) {
  const r = await call(null, 'POST', '/api/auth/login', { email, password });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id: r.body.user.id, token: r.body.accessToken, cookie: r.cookie, user: r.body.user };
}
async function addDoer(name) {
  const email = `${name.toLowerCase()}@example.com`;
  assert.equal((await call(admin, 'POST', '/api/users', { name, email, password: 'Initial1' })).status, 201);
  const first = await login(email, 'Initial1');
  const r = await call(first, 'POST', '/api/auth/change-password', { currentPassword: 'Initial1', newPassword: PASS });
  assert.equal(r.status, 200);
  return { id: first.id, token: r.body.accessToken, cookie: r.cookie, email };
}
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
async function addTask(by, to, extra = {}) {
  const r = await call(by, 'POST', '/api/tasks', {
    title: 'Write report', type: 'GENERAL', priority: 'HIGH', deadline: inDays(3), assigneeIds: [].concat(to).map((u) => u.id), ...extra,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.ids;
}
const inbox = async (who) => (await call(who, 'GET', '/api/notifications')).body;
const clear = () => query('DELETE FROM notifications');

before(async () => {
  const conn = await mysql.createConnection(connectionOptions);
  await conn.query(`DROP DATABASE IF EXISTS \`${process.env.DB_NAME}\``);
  await conn.end();
  await migrate(() => {});
  await ensureAdmin({ ADMIN_NAME: 'Boss', ADMIN_EMAIL: 'boss@example.com', ADMIN_PASSWORD: PASS }, () => {});
  const server = http.createServer(createApp());
  io = attachRealtime(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login('boss@example.com', PASS);
  [asha, ben, cara] = [await addDoer('Asha'), await addDoer('Ben'), await addDoer('Cara')];
});
after(async () => {
  await io?.close();
  await pool.end();
});

test('setup can run again without adding a second admin or re-migrating', async () => {
  await migrate(() => assert.fail('nothing should be applied'));
  await ensureAdmin({}, () => {});
  assert.equal((await query("SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN'"))[0].n, 1);
});

test('requests without a valid token are refused', async () => {
  for (const path of ['/api/tasks', '/api/users', '/api/notifications', '/api/dashboard/me']) {
    assert.equal((await call(null, 'GET', path)).status, 401);
    assert.equal((await call({ token: `${asha.token}x` }, 'GET', path)).status, 401);
  }
});

test('login gives the same answer for a wrong password and an unknown email, and is rate limited', async () => {
  const a = await call(null, 'POST', '/api/auth/login', { email: asha.email, password: 'nope' });
  const b = await call(null, 'POST', '/api/auth/login', { email: 'ghost@example.com', password: 'nope' });
  assert.deepEqual([a.status, a.body], [401, b.body]);
  let last;
  for (let i = 0; i < 11; i++) last = await call(null, 'POST', '/api/auth/login', { email: 'brute@example.com', password: 'nope' });
  assert.equal(last.status, 429);
});

test('a new doer must choose their own password before using the app', async () => {
  await call(admin, 'POST', '/api/users', { name: 'Newbie', email: 'newbie@example.com', password: 'Initial1' });
  const u = await login('newbie@example.com', 'Initial1');
  assert.equal(u.user.mustChangePassword, true);
  const r = await call(u, 'GET', '/api/tasks');
  assert.deepEqual([r.status, r.body.code], [403, 'PASSWORD_CHANGE_REQUIRED']);
});

test('refresh rotates the cookie; replaying an old one ends the session', async () => {
  const s = await login(cara.email, PASS);
  const refresh = (cookie) => call(null, 'POST', '/api/auth/refresh', undefined, { Cookie: cookie });
  const one = await refresh(s.cookie);
  assert.equal(one.status, 200);
  assert.notEqual(one.cookie, s.cookie);
  assert.equal((await refresh(s.cookie)).status, 200, 'a second tab refreshing at the same moment is fine');
  await query('UPDATE refresh_tokens SET rotated_at = NOW() - INTERVAL 1 HOUR WHERE rotated_at IS NOT NULL');
  assert.equal((await refresh(s.cookie)).status, 401);
  assert.equal((await refresh(one.cookie)).status, 401, 'the whole session is revoked');
});

test('logout ends the session', async () => {
  const s = await login(cara.email, PASS);
  assert.equal((await call(null, 'POST', '/api/auth/logout', undefined, { Cookie: s.cookie })).status, 204);
  assert.equal((await call(null, 'POST', '/api/auth/refresh', undefined, { Cookie: s.cookie })).status, 401);
});

test('doers cannot use admin features', async () => {
  const attempts = [
    ['GET', '/api/users'], ['POST', '/api/users', { name: 'Xx', email: 'x@example.com', password: PASS }],
    ['PATCH', `/api/users/${ben.id}`, { isActive: false }], ['POST', `/api/users/${ben.id}/reset-password`, { password: PASS }],
    ['GET', '/api/dashboard/admin'], ['GET', '/api/dashboard/performance'], ['GET', '/api/tasks?scope=all'],
  ];
  for (const [m, p, b] of attempts) assert.equal((await call(asha, m, p, b)).status, 403, `${m} ${p}`);
});

test('a doer sees only their own tasks', async () => {
  const [a, b] = await addTask(admin, [asha, ben], { title: 'Private work' });
  const list = (await call(asha, 'GET', '/api/tasks?limit=100')).body.tasks;
  assert.ok(list.some((t) => t.id === a));
  assert.ok(list.every((t) => t.assignedTo === asha.id));
  assert.equal((await call(asha, 'GET', `/api/tasks?assignee=${ben.id}`)).body.total, 0);
  for (const [m, p, body] of [['GET', ''], ['PATCH', '', { title: 'Hacked' }], ['PATCH', '/status', { status: 'COMPLETED' }],
    ['POST', '/comments', { body: 'hi' }], ['DELETE', '']]) {
    assert.equal((await call(asha, m, `/api/tasks/${b}${p}`, body)).status, 404, `${m} ${p}`);
  }
  assert.equal((await call(admin, 'GET', '/api/tasks?scope=all&limit=100')).body.tasks.filter((t) => t.title === 'Private work').length, 2);
});

test('creating a task notifies its assignee and nobody else', async () => {
  await clear();
  const [id] = await addTask(admin, asha, { title: 'Quarterly plan' });
  const box = await inbox(asha);
  assert.equal(box.unread, 1);
  assert.equal(box.notifications[0].message, 'Boss assigned you "Quarterly plan"');
  assert.equal(box.notifications[0].taskId, id);
  assert.equal((await inbox(ben)).unread, 0);
  assert.equal((await inbox(admin)).unread, 0);
});

test('a doer can assign work to another doer, but not to an admin', async () => {
  await clear();
  const [id] = await addTask(asha, ben, { title: 'Peer review' });
  assert.equal((await inbox(ben)).unread, 1);
  assert.equal((await inbox(admin)).unread, 0);
  assert.ok((await call(asha, 'GET', '/api/tasks?scope=created')).body.tasks.some((t) => t.id === id));
  assert.ok(!(await call(asha, 'GET', '/api/tasks')).body.tasks.some((t) => t.id === id));
  const r = await call(asha, 'POST', '/api/tasks', {
    title: 'Upwards', type: 'GENERAL', priority: 'LOW', deadline: inDays(1), assigneeIds: [admin.id],
  });
  assert.equal(r.status, 400);
});

test('moving a task sets and clears completion, and notifies the creator', async () => {
  await clear();
  const [id] = await addTask(admin, asha);
  const move = (status) => call(asha, 'PATCH', `/api/tasks/${id}/status`, { status });
  const get = async () => (await call(asha, 'GET', `/api/tasks/${id}`)).body;
  assert.equal((await move('COMPLETED')).status, 204);
  assert.ok((await get()).task.completedAt);
  assert.equal((await inbox(admin)).notifications[0].message, 'Asha moved "Write report" to Completed');
  await move('COMPLETED');
  assert.equal((await inbox(admin)).unread, 1, 'no notification when nothing changed');
  await move('IN_PROGRESS');
  assert.equal((await get()).task.completedAt, null);
  assert.equal((await move('DONE')).status, 400);
});

test('an assignee cannot edit or delete a task someone gave them', async () => {
  const [id] = await addTask(admin, asha);
  assert.equal((await call(asha, 'PATCH', `/api/tasks/${id}`, { deadline: inDays(90) })).status, 403);
  assert.equal((await call(asha, 'DELETE', `/api/tasks/${id}`)).status, 403);
});

test('editing and reassigning notify the right people', async () => {
  const [id] = await addTask(admin, asha, { title: 'Handover' });
  await clear();
  await call(admin, 'PATCH', `/api/tasks/${id}`, { priority: 'URGENT', title: 'Handover' });
  assert.equal((await inbox(asha)).notifications[0].message, 'Boss changed the priority of "Handover"');
  await clear();
  await call(admin, 'PATCH', `/api/tasks/${id}`, { assignedTo: ben.id });
  assert.deepEqual((await inbox(ben)).notifications.map((n) => n.type), ['TASK_ASSIGNED']);
  const old = (await inbox(asha)).notifications;
  assert.deepEqual(old.map((n) => [n.type, n.taskId]), [['TASK_REMOVED', null]]);
  assert.equal((await call(asha, 'GET', `/api/tasks/${id}`)).status, 404);
});

test('comments notify the other people on the task', async () => {
  const [id] = await addTask(asha, ben);
  await clear();
  await call(ben, 'POST', `/api/tasks/${id}/comments`, { body: 'Started' });
  assert.equal((await inbox(asha)).notifications[0].type, 'COMMENT_ADDED');
  assert.equal((await inbox(ben)).unread, 0);
  assert.equal((await inbox(admin)).unread, 0);
  await call(admin, 'POST', `/api/tasks/${id}/comments`, { body: 'Looks good' });
  await call(ben, 'POST', `/api/tasks/${id}/comments`, { body: 'Thanks' });
  assert.equal((await inbox(admin)).unread, 1, 'an admin who commented hears the reply');
  assert.equal((await call(ben, 'GET', `/api/tasks/${id}`)).body.comments.length, 3);
});

test('deleting a task keeps the notification but drops its link', async () => {
  const [id] = await addTask(admin, asha, { title: 'Obsolete' });
  await clear();
  assert.equal((await call(admin, 'DELETE', `/api/tasks/${id}`)).status, 204);
  const [n] = (await inbox(asha)).notifications;
  assert.deepEqual([n.type, n.taskId], ['TASK_REMOVED', null]);
});

test('notifications cannot be marked read by someone else', async () => {
  await clear();
  await addTask(admin, asha);
  const [n] = (await inbox(asha)).notifications;
  await call(ben, 'POST', `/api/notifications/${n.id}/read`);
  assert.equal((await inbox(asha)).unread, 1);
  await call(asha, 'POST', `/api/notifications/${n.id}/read`);
  assert.equal((await inbox(asha)).unread, 0);
});

test('live events reach only the people concerned', async () => {
  const open = (who) => new Promise((resolve, reject) => {
    const s = connect(base, { auth: { token: who.token }, transports: ['websocket'], reconnection: false });
    s.got = [];
    s.on('notification', (n) => s.got.push(n.message));
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
  await assert.rejects(open({ token: 'bad' }));
  const [a, b, boss] = await Promise.all([open(asha), open(ben), open(admin)]);
  await addTask(admin, asha, { title: 'Live one' });
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual([a.got, b.got, boss.got], [['Boss assigned you "Live one"'], [], []]);
  for (const s of [a, b, boss]) s.close();
});

test('bad input is rejected with a readable message', async () => {
  const good = { title: 'Valid', type: 'GENERAL', priority: 'LOW', deadline: inDays(1), assigneeIds: [asha.id] };
  for (const bad of [{ title: ' ' }, { type: 'NOPE' }, { priority: 'MAX' }, { deadline: inDays(-1) }, { deadline: 'soon' }, { assigneeIds: [] },
    { assigneeIds: [999999] }, { title: { $gt: '' } }]) {
    const r = await call(admin, 'POST', '/api/tasks', { ...good, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.body.error);
  }
  const evil = "Robert'); DROP TABLE tasks;--";
  const [id] = await addTask(admin, asha, { title: evil });
  assert.equal((await call(admin, 'GET', `/api/tasks/${id}`)).body.task.title, evil);
  assert.equal((await call(admin, 'GET', `/api/tasks?scope=all&q=${encodeURIComponent('%')}`)).body.total, 0, '% is matched literally');
});

test('dashboards and performance add up', async () => {
  await query('DELETE FROM tasks');
  const ids = await addTask(admin, [asha, asha, ben, cara].filter((v, i, a) => a.indexOf(v) === i));
  const [late] = await addTask(admin, asha);
  const [overdue] = await addTask(admin, ben);
  await call(asha, 'PATCH', `/api/tasks/${ids[0]}/status`, { status: 'COMPLETED' });
  await call(asha, 'PATCH', `/api/tasks/${late}/status`, { status: 'COMPLETED' });
  await query('UPDATE tasks SET deadline = NOW() - INTERVAL 1 DAY WHERE id IN (?)', [[late, overdue]]);

  const me = (await call(asha, 'GET', '/api/dashboard/me?tz=%2B05:30')).body;
  assert.deepEqual([me.counts.total, me.counts.completed, me.counts.onTime], [2, 2, 1]);
  assert.equal(me.trend.length, 14);
  assert.equal(me.trend.at(-1).count, 2, 'finished today, in the viewer\'s time zone');

  const all = (await call(admin, 'GET', '/api/dashboard/admin')).body;
  assert.deepEqual([all.counts.total, all.counts.completed, all.counts.overdue], [5, 2, 1]);
  assert.equal(all.doers[0].id, ben.id, 'most overdue first');

  const perf = (await call(admin, 'GET', '/api/dashboard/performance?days=30')).body.doers;
  const row = (u) => perf.find((d) => d.id === u.id);
  assert.equal(perf[0].id, asha.id);
  assert.deepEqual([row(asha).completed, row(asha).onTime, row(asha).late], [2, 1, 1]);
  assert.deepEqual([row(ben).completed, row(ben).open, row(ben).overdue], [0, 2, 1]);
});

test('deactivating a doer signs them out at once; resetting a password does too', async () => {
  await call(admin, 'PATCH', `/api/users/${cara.id}`, { isActive: false });
  assert.equal((await call(cara, 'GET', '/api/tasks')).status, 401);
  assert.equal((await call(null, 'POST', '/api/auth/login', { email: cara.email, password: PASS })).status, 403);
  await call(admin, 'PATCH', `/api/users/${cara.id}`, { isActive: true });
  await login(cara.email, PASS);
  await call(admin, 'POST', `/api/users/${ben.id}/reset-password`, { password: 'Fresh1234' });
  assert.equal((await call(ben, 'GET', '/api/tasks')).status, 401);
  assert.equal((await login(ben.email, 'Fresh1234')).user.mustChangePassword, true);
});
