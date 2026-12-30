import { useSearchParams } from 'react-router-dom';

export const STATUSES = { PENDING: 'Pending', IN_PROGRESS: 'In progress', COMPLETED: 'Completed' };
export const PRIORITIES = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', URGENT: 'Urgent' };
export const TYPES = {
  GENERAL: 'General', DEVELOPMENT: 'Development', DESIGN: 'Design', RESEARCH: 'Research',
  DOCUMENTATION: 'Documentation', MEETING: 'Meeting', SUPPORT: 'Support', MAINTENANCE: 'Maintenance',
};

export const isOverdue = (t) => t.status !== 'COMPLETED' && new Date(t.deadline) < new Date();

const sameDay = (a, b) => a.toDateString() === b.toDateString();
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const dayYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const formatDate = (v) => {
  const d = new Date(v);
  return (d.getFullYear() === new Date().getFullYear() ? day : dayYear).format(d);
};
export const formatDateTime = (v) => `${formatDate(v)}, ${time.format(new Date(v))}`;
export function formatDue(v) {
  const d = new Date(v);
  const now = new Date();
  const shift = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  if (sameDay(d, now)) return `Today, ${time.format(d)}`;
  if (sameDay(d, shift(1))) return `Tomorrow, ${time.format(d)}`;
  if (sameDay(d, shift(-1))) return 'Yesterday';
  return formatDate(d);
}
export function timeAgo(v) {
  const s = (Date.now() - new Date(v)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)} d ago`;
  return formatDate(v);
}
export function formatHours(h) {
  if (h == null) return '–';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  return h < 48 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} days`;
}
export const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

/** Date to the value a datetime-local input expects, in local time. */
export const toLocalInput = (v) => {
  const d = new Date(v);
  return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function utcOffset() {
  const m = -new Date().getTimezoneOffset();
  const pad = (n) => String(n).padStart(2, '0');
  return `${m < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(m) / 60))}:${pad(Math.abs(m) % 60)}`;
}

/** The open task is part of the URL, so it can be linked to and Back closes it. */
export function useOpenTask() {
  const [params, setParams] = useSearchParams();
  const set = (id) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (id) next.set('task', id); else next.delete('task');
    return next;
  }, { replace: !id });
  return [params.get('task'), set];
}
