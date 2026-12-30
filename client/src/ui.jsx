import { CalendarClock, TriangleAlert, X } from './icons.js';
import { useEffect, useId, useRef } from 'react';
import { PRIORITIES, STATUSES, formatDateTime, formatDue, isOverdue, percent } from './lib.js';

/** A native dialog: focus stays inside and Esc closes it. `side` makes it a right-hand panel. */
export function Dialog({ title, onClose, side, children }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el.open) el.showModal();
    // Start in the first field of a form, not on the Close button.
    if (!side) el.querySelector('form input')?.focus();
    return () => el.close();
  }, [side]);
  return (
    <dialog
      ref={ref} className={side ? 'panel-dialog' : 'modal'} aria-labelledby={titleId}
      onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }}
      onMouseDown={(e) => { if (side && e.target === ref.current) onClose(); }}
    >
      <div className="dialog-body">
        <header className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Confirm({ title, children, action, busy, onConfirm, onClose }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="confirm-text">{children}</p>
      <footer className="dialog-foot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn danger" disabled={busy} onClick={onConfirm}>{action}</button>
      </footer>
    </Dialog>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export const Options = ({ of }) => Object.entries(of).map(([v, label]) => <option key={v} value={v}>{label}</option>);

export function Avatar({ name, size = 24 }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('');
  const tone = [...name].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 6, 0);
  return <span className={`avatar tone-${tone}`} style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden>{initials}</span>;
}

export const Status = ({ value }) => <span className={`status ${value}`}><i />{STATUSES[value]}</span>;

const LEVEL = { LOW: 1, MEDIUM: 2, HIGH: 3, URGENT: 4 };
export const Priority = ({ value }) => (
  <span className={`priority ${value}`}>
    <span className="bars" aria-hidden>{[1, 2, 3, 4].map((n) => <i key={n} className={n <= LEVEL[value] ? 'on' : ''} />)}</span>
    {PRIORITIES[value]}
  </span>
);

export function Due({ task }) {
  if (task.status === 'COMPLETED') return <span className="due">Done {formatDue(task.completedAt)}</span>;
  const late = isOverdue(task);
  const Icon = late ? TriangleAlert : CalendarClock;
  return (
    <span className={`due ${late ? 'late' : ''}`} title={formatDateTime(task.deadline)}>
      <Icon size={13} aria-hidden />{late && 'Overdue · '}{formatDue(task.deadline)}
    </span>
  );
}

const PARTS = [['completed', 'COMPLETED'], ['inProgress', 'IN_PROGRESS'], ['pending', 'PENDING']];
/** Completed / in progress / pending as one proportional bar. */
export function ProgressBar({ counts, thick }) {
  const total = counts.completed + counts.inProgress + counts.pending;
  const text = PARTS.map(([k, s]) => `${counts[k]} ${STATUSES[s].toLowerCase()}`).join(', ');
  return (
    <div className={`progress ${thick ? 'thick' : ''}`} role="img" aria-label={text} title={text}>
      {total > 0 && PARTS.map(([k, s]) => counts[k] > 0 && <i key={k} className={s} style={{ flexGrow: counts[k] }} />)}
    </div>
  );
}
export const completion = (c) => percent(c.completed, c.completed + c.inProgress + c.pending);

export const Empty = ({ title, children }) => <div className="empty"><strong>{title}</strong>{children && <p>{children}</p>}</div>;

/** Shows loading and error states for a query, then its children. */
export function Load({ query, children }) {
  if (query.data) return children(query.data);
  if (query.error) {
    return (
      <Empty title="This could not be loaded">
        {query.error.message} <button className="link" onClick={() => query.refetch()}>Try again</button>
      </Empty>
    );
  }
  return <div className="loading" aria-busy="true"><span className="spinner" /></div>;
}
