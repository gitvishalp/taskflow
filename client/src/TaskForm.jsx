import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from './api.js';
import { useAuth } from './auth.jsx';
import { PRIORITIES, TYPES, toLocalInput } from './lib.js';
import { useToast } from './toast.jsx';
import { Avatar, Dialog, Field, Options } from './ui.jsx';

const tomorrowEvening = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(18, 0, 0, 0);
  return toLocalInput(d);
};

export const useAssignable = () => useQuery({
  queryKey: ['doers', 'assignable'], queryFn: () => api('GET', '/users/assignable'), select: (d) => d.users,
});

/** Creates a task, or edits the one passed in. */
export default function TaskForm({ task, onClose }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const toast = useToast();
  const people = useAssignable();
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(() => ({
    title: task?.title ?? '', description: task?.description ?? '', type: task?.type ?? 'GENERAL',
    priority: task?.priority ?? 'MEDIUM', deadline: task ? toLocalInput(task.deadline) : tomorrowEvening(),
    people: task ? [task.assignedTo] : [],
  }));
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const save = useMutation({
    mutationFn: () => {
      const { people: assignees, deadline, ...rest } = form;
      const iso = new Date(deadline).toISOString();
      if (!task) return api('POST', '/tasks', { ...rest, deadline: iso, assigneeIds: assignees });
      // Send only what changed, so someone else's edit to another field is kept.
      const changes = Object.fromEntries(Object.entries(rest).filter(([k, v]) => v.trim() !== task[k]));
      if (deadline !== toLocalInput(task.deadline)) changes.deadline = iso;
      if (assignees[0] !== task.assignedTo) changes.assignedTo = assignees[0];
      return api('PATCH', `/tasks/${task.id}`, changes);
    },
    onSuccess: () => {
      for (const key of ['tasks', 'task', 'dashboard', 'doers']) client.invalidateQueries({ queryKey: [key] });
      toast(task ? 'Changes saved' : form.people.length > 1 ? `Task assigned to ${form.people.length} people` : 'Task assigned');
      onClose();
    },
  });

  const toggle = (id) => setForm({
    ...form,
    people: task ? [id] : form.people.includes(id) ? form.people.filter((p) => p !== id) : [...form.people, id],
  });
  const all = people.data ?? [];
  const matches = all.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <Dialog title={task ? 'Edit task' : 'New task'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Title">
          <input required minLength={3} maxLength={160} value={form.title} onChange={set('title')} />
        </Field>
        <Field label="Description">
          <textarea rows={3} maxLength={5000} value={form.description} onChange={set('description')} />
        </Field>
        <div className="row-3">
          <Field label="Type"><select value={form.type} onChange={set('type')}><Options of={TYPES} /></select></Field>
          <Field label="Priority"><select value={form.priority} onChange={set('priority')}><Options of={PRIORITIES} /></select></Field>
          <Field label="Deadline">
            <input type="datetime-local" required min={task ? undefined : toLocalInput(new Date())} value={form.deadline} onChange={set('deadline')} />
          </Field>
        </div>
        <fieldset className="people">
          <legend>Assign to{!task && form.people.length > 1 && ` ${form.people.length} people`}</legend>
          {all.length > 8 && <input type="search" placeholder="Find a person" aria-label="Find a person" value={search} onChange={(e) => setSearch(e.target.value)} />}
          <div className="people-list">
            {matches.map((p) => (
              <label key={p.id} className={form.people.includes(p.id) ? 'on' : ''}>
                <input type={task ? 'radio' : 'checkbox'} name="assignee" checked={form.people.includes(p.id)} onChange={() => toggle(p.id)} />
                <Avatar name={p.name} size={22} />{p.name}{p.id === user.id && ' (you)'}
              </label>
            ))}
            {people.isSuccess && !all.length && <p className="muted">There are no active doers yet.{user.role === 'ADMIN' && ' Add one on the Doers page first.'}</p>}
            {all.length > 0 && !matches.length && <p className="muted">No one matches “{search}”.</p>}
          </div>
          {!task && form.people.length > 1 && <p className="field-hint">Each person gets their own copy, tracked separately.</p>}
        </fieldset>
        {save.error && <p className="form-error" role="alert">{save.error.message}</p>}
        <footer className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={save.isPending || !form.people.length}>{task ? 'Save changes' : 'Assign task'}</button>
        </footer>
      </form>
    </Dialog>
  );
}
