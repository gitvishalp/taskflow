import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Columns3, List, Search } from '../icons.js';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, queryString } from '../api.js';
import Board from '../Board.jsx';
import { PRIORITIES, TYPES, useOpenTask } from '../lib.js';
import { useAssignable } from '../TaskForm.jsx';
import { Avatar, Due, Empty, Load, Options, Priority, Status } from '../ui.jsx';

const COPY = {
  all: ['All tasks', 'assigneeName'],
  assigned: ['My tasks', 'creatorName'],
  created: ['Assigned by me', 'assigneeName'],
};
const FILTERS = ['q', 'priority', 'type', 'assignee', 'overdue'];

export default function TasksPage({ scope }) {
  const [title, person] = COPY[scope];
  const [params, setParams] = useSearchParams();
  const [, openTask] = useOpenTask();
  const people = useAssignable();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const view = params.get('view') === 'list' ? 'list' : 'board';

  const update = (changes) => setParams((p) => {
    const next = new URLSearchParams(p);
    next.delete('page');
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    return next;
  }, { replace: true });

  const q = params.get('q') ?? '';
  useEffect(() => {
    if (search.trim() === q) return undefined;
    const t = setTimeout(() => update({ q: search.trim() }), 300);
    return () => clearTimeout(t);
  });

  const key = FILTERS.map((f) => params.get(f) ?? '').join('\n');
  const filters = useMemo(() => ({ scope, ...Object.fromEntries(key.split('\n').map((v, i) => [FILTERS[i], v])) }), [scope, key]);
  const active = FILTERS.some((f) => params.get(f));

  return (
    <div className={view === 'board' ? 'page fill' : 'page'}>
      <div className="page-head">
        <h1>{title}</h1>
        <div className="segmented small" role="group" aria-label="View">
          <button className={view === 'board' ? 'on' : ''} aria-pressed={view === 'board'} onClick={() => update({ view: '' })}><Columns3 size={14} aria-hidden />Board</button>
          <button className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => update({ view: 'list' })}><List size={14} aria-hidden />List</button>
        </div>
      </div>
      <div className="filters">
        <span className="search"><Search size={15} aria-hidden /><input type="search" placeholder="Search titles" aria-label="Search titles" value={search} onChange={(e) => setSearch(e.target.value)} /></span>
        <select aria-label="Priority" value={params.get('priority') ?? ''} onChange={(e) => update({ priority: e.target.value })}><option value="">Any priority</option><Options of={PRIORITIES} /></select>
        <select aria-label="Type" value={params.get('type') ?? ''} onChange={(e) => update({ type: e.target.value })}><option value="">Any type</option><Options of={TYPES} /></select>
        {scope !== 'assigned' && (
          <select aria-label="Doer" value={params.get('assignee') ?? ''} onChange={(e) => update({ assignee: e.target.value })}>
            <option value="">Any doer</option>
            {people.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <label className="check"><input type="checkbox" checked={params.get('overdue') === '1'} onChange={(e) => update({ overdue: e.target.checked ? '1' : '' })} />Overdue only</label>
        {active && <button className="link" onClick={() => { setSearch(''); update(Object.fromEntries(FILTERS.map((f) => [f, '']))); }}>Clear filters</button>}
      </div>
      {view === 'board'
        ? <Board filters={filters} person={person} onOpen={openTask} />
        : <TaskTable filters={filters} page={Number(params.get('page')) || 1} setPage={(n) => update({ page: String(n) })} onOpen={openTask} filtered={active} />}
    </div>
  );
}

function TaskTable({ filters, page, setPage, onOpen, filtered }) {
  const list = useQuery({
    queryKey: ['tasks', 'list', filters, page],
    queryFn: () => api('GET', `/tasks${queryString({ ...filters, page, limit: 25 })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <Load query={list}>
      {({ tasks, total, hasMore }) => (tasks.length ? (
        <div className="surface">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Task</th><th>Assigned to</th><th>Status</th><th>Priority</th><th>Type</th><th>Deadline</th></tr></thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id} className="clickable" onClick={() => onOpen(t.id)}>
                    <td className="grow"><button className="row-link" onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>{t.title}</button></td>
                    <td><span className="person"><Avatar name={t.assigneeName} size={22} />{t.assigneeName}</span></td>
                    <td><Status value={t.status} /></td>
                    <td><Priority value={t.priority} /></td>
                    <td>{TYPES[t.type] ?? t.type}</td>
                    <td><Due task={t} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <footer className="pager">
            <span>{(page - 1) * 25 + 1}–{(page - 1) * 25 + tasks.length} of {total}</span>
            <button className="btn small" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="btn small" disabled={!hasMore} onClick={() => setPage(page + 1)}>Next</button>
          </footer>
        </div>
      ) : (
        <Empty title={filtered ? 'No tasks match these filters' : 'No tasks yet'}>{filtered ? 'Try clearing a filter.' : 'Use New task to assign one.'}</Empty>
      ))}
    </Load>
  );
}
