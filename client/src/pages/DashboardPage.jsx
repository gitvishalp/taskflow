import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from '../icons.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, queryString } from '../api.js';
import { useAuth } from '../auth.jsx';
import { STATUSES, formatDate, percent, timeAgo, useOpenTask, utcOffset } from '../lib.js';
import { Avatar, Due, Empty, Load, Priority, ProgressBar, completion } from '../ui.jsx';

export default function DashboardPage() {
  const { user } = useAuth();
  const admin = user.role === 'ADMIN';
  const [, openTask] = useOpenTask();
  const data = useQuery({
    queryKey: ['dashboard', admin ? 'admin' : 'me'],
    queryFn: () => api('GET', `/dashboard/${admin ? 'admin' : 'me'}${queryString({ tz: utcOffset() })}`),
    refetchInterval: 5 * 60_000, // tasks become overdue without anyone changing them
  });
  return (
    <div className="page">
      <div className="page-head"><h1>{admin ? 'Team dashboard' : `Hello, ${user.name.split(' ')[0]}`}</h1></div>
      <Load query={data}>
        {(d) => (
          <>
            <Overview counts={d.counts} admin={admin} />
            <div className="grid">
              <div className="stack">
                {admin ? <DoerProgress doers={d.doers} /> : <DueNext tasks={d.upcoming} onOpen={openTask} />}
                <Trend trend={d.trend} />
              </div>
              <div className="stack">
                {admin && <DueNext tasks={d.upcoming} admin onOpen={openTask} />}
                {admin ? <Activity items={d.activity} onOpen={openTask} /> : <OpenByPriority rows={d.priorities} />}
              </div>
            </div>
          </>
        )}
      </Load>
    </div>
  );
}

function Overview({ counts, admin }) {
  const done = completion(counts);
  return (
    <section className="surface overview" aria-label="Overview">
      <div className="headline">
        <span className="big">{done}%</span>
        <span>{counts.completed} of {counts.total} {admin ? 'tasks' : 'of your tasks'} completed</span>
      </div>
      <ProgressBar counts={counts} thick />
      <dl className="stats">
        <div><dt><i className="dot PENDING" />{STATUSES.PENDING}</dt><dd>{counts.pending}</dd></div>
        <div><dt><i className="dot IN_PROGRESS" />{STATUSES.IN_PROGRESS}</dt><dd>{counts.inProgress}</dd></div>
        <div><dt><i className="dot COMPLETED" />{STATUSES.COMPLETED}</dt><dd>{counts.completed}</dd></div>
        <div className={counts.overdue ? 'late' : ''}>
          <dt>{counts.overdue > 0 && <TriangleAlert size={13} aria-hidden />}Overdue</dt>
          <dd>{counts.overdue ? <Link to="/tasks?overdue=1">{counts.overdue}</Link> : 0}</dd>
        </div>
        <div><dt>Due in 7 days</dt><dd>{counts.dueSoon}</dd></div>
        <div><dt>Finished on time</dt><dd>{counts.completed ? `${percent(counts.onTime, counts.completed)}%` : '–'}</dd></div>
      </dl>
    </section>
  );
}

function DoerProgress({ doers }) {
  const [all, setAll] = useState(false);
  const shown = all ? doers : doers.slice(0, 8);
  return (
    <section className="surface">
      <h2>Progress by doer</h2>
      {!doers.length && <Empty title="No doers yet"><Link to="/doers">Add your first doer</Link> to start assigning tasks.</Empty>}
      <ul className="doer-progress">
        {shown.map((u) => (
          <li key={u.id}>
            <Link to={`/tasks?assignee=${u.id}`} className="person"><Avatar name={u.name} />{u.name}</Link>
            <ProgressBar counts={u} />
            <span className="num">{u.completed}/{u.total}</span>
            <span className={`num ${u.overdue ? 'late' : 'faint'}`}>{u.overdue ? `${u.overdue} overdue` : u.total ? 'On track' : 'No tasks'}</span>
          </li>
        ))}
      </ul>
      {doers.length > 8 && <button className="link pad" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${doers.length}`}</button>}
    </section>
  );
}

function DueNext({ tasks, admin, onOpen }) {
  return (
    <section className="surface">
      <h2>Due next</h2>
      {!tasks.length && <Empty title="Nothing open">{admin ? 'Every task is completed.' : 'You are all caught up.'}</Empty>}
      <ul className="due-list">
        {tasks.map((t) => (
          <li key={t.id}>
            <button onClick={() => onOpen(t.id)}>
              <i className={`dot ${t.status}`} title={STATUSES[t.status]} />
              <span className="t">{t.title}</span>
              {admin && <Avatar name={t.assigneeName} size={20} />}
              <Due task={t} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Trend({ trend }) {
  const [at, setAt] = useState(null);
  const max = Math.max(4, ...trend.map((d) => d.count));
  const total = trend.reduce((n, d) => n + d.count, 0);
  const label = (d) => formatDate(`${d.day}T12:00`);
  return (
    <section className="surface">
      <h2>Completed in the last 14 days <span className="sub">{at === null ? `${total} in total` : `${label(trend[at])}: ${trend[at].count}`}</span></h2>
      <div className="trend" onMouseLeave={() => setAt(null)}>
        <span className="gridline" style={{ bottom: '100%' }}>{max}</span>
        {trend.map((d, i) => (
          <div key={d.day} className={`bar ${at === i ? 'on' : ''}`} onMouseEnter={() => setAt(i)} role="img" aria-label={`${label(d)}: ${d.count} completed`}>
            <i style={{ height: `${(d.count / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="trend-axis"><span>{label(trend[0])}</span><span>Today</span></div>
    </section>
  );
}

function OpenByPriority({ rows }) {
  const count = Object.fromEntries(rows.map((r) => [r.priority, r.count]));
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className="surface">
      <h2>Open tasks by priority</h2>
      <ul className="priority-bars">
        {['URGENT', 'HIGH', 'MEDIUM', 'LOW'].map((p) => (
          <li key={p}><Priority value={p} /><span className="track"><i style={{ width: `${((count[p] ?? 0) / max) * 100}%` }} /></span><span className="num">{count[p] ?? 0}</span></li>
        ))}
      </ul>
    </section>
  );
}

function Activity({ items, onOpen }) {
  return (
    <section className="surface">
      <h2>Recent activity</h2>
      {!items.length && <Empty title="No activity yet" />}
      <ul className="activity">
        {items.map((a) => (
          <li key={a.id}>
            <Avatar name={a.actorName} />
            <span><strong>{a.actorName}</strong> {a.message} <button className="link" onClick={() => onOpen(a.taskId)}>{a.title}</button></span>
            <time>{timeAgo(a.createdAt)}</time>
          </li>
        ))}
      </ul>
    </section>
  );
}
