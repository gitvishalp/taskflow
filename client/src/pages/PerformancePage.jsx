import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { formatHours, percent } from '../lib.js';
import { Avatar, Empty, Load } from '../ui.jsx';

const PERIODS = { 7: '7 days', 30: '30 days', 90: '90 days', all: 'All time' };

export default function PerformancePage() {
  const [days, setDays] = useState('30');
  const data = useQuery({
    queryKey: ['dashboard', 'performance', days],
    queryFn: () => api('GET', `/dashboard/performance?days=${days}`),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="page">
      <div className="page-head">
        <h1>Doer performance</h1>
        <div className="segmented small" role="group" aria-label="Period">
          {Object.entries(PERIODS).map(([v, label]) => (
            <button key={v} className={days === v ? 'on' : ''} aria-pressed={days === v} onClick={() => setDays(v)}>{label}</button>
          ))}
        </div>
      </div>
      <Load query={data}>
        {({ doers }) => {
          if (!doers.length) return <Empty title="No doers yet"><Link to="/doers">Add a doer</Link> to start tracking performance.</Empty>;
          const sum = (k) => doers.reduce((n, d) => n + d[k], 0);
          const completed = sum('completed');
          const max = Math.max(1, ...doers.map((d) => d.completed));
          return (
            <>
              <section className="surface overview" aria-label="Team totals">
                <dl className="stats flush">
                  <div><dt>Completed</dt><dd>{completed}</dd></div>
                  <div><dt>Finished on time</dt><dd>{completed ? `${percent(sum('onTime'), completed)}%` : '–'}</dd></div>
                  <div><dt>Open now</dt><dd>{sum('open')}</dd></div>
                  <div className={sum('overdue') ? 'late' : ''}><dt>Overdue now</dt><dd>{sum('overdue')}</dd></div>
                </dl>
              </section>
              <section className="surface">
                <h2>Tasks completed <span className="legend"><i className="dot COMPLETED" />On time <i className="dot PENDING" />Late</span></h2>
                <div className="table-wrap">
                  <table className="performance">
                    <thead><tr><th>Doer</th><th className="grow">Completed</th><th className="r">On time</th><th className="r">Average time</th><th className="r">Open now</th><th className="r">Overdue now</th></tr></thead>
                    <tbody>
                      {doers.map((d) => (
                        <tr key={d.id}>
                          <td><Link className="person" to={`/tasks?assignee=${d.id}`}><Avatar name={d.name} />{d.name}{!d.isActive && <span className="muted">(inactive)</span>}</Link></td>
                          <td>
                            <div className="perf-bar" role="img" aria-label={`${d.completed} completed: ${d.onTime} on time, ${d.late} late`} title={`${d.onTime} on time, ${d.late} late`}>
                              <span className="fill" style={{ width: `${(d.completed / max) * 88}%` }}>
                                {d.onTime > 0 && <i className="COMPLETED" style={{ flexGrow: d.onTime }} />}
                                {d.late > 0 && <i className="PENDING" style={{ flexGrow: d.late }} />}
                              </span>
                              <b>{d.completed}</b>
                            </div>
                          </td>
                          <td className="r">{d.completed ? `${percent(d.onTime, d.completed)}%` : '–'}</td>
                          <td className="r">{formatHours(d.avgHours)}</td>
                          <td className="r">{d.open}</td>
                          <td className={`r ${d.overdue ? 'late' : ''}`}>{d.overdue}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="muted pad">Average time runs from when a task was created to when it was completed. Open and overdue are as of now, whatever the period.</p>
              </section>
            </>
          );
        }}
      </Load>
    </div>
  );
}
