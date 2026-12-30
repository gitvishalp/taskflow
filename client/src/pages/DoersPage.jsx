import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from '../icons.js';
import { useState } from 'react';
import { api } from '../api.js';
import { timeAgo } from '../lib.js';
import { useToast } from '../toast.jsx';
import { Avatar, Confirm, Dialog, Empty, Field, Load, ProgressBar } from '../ui.jsx';

function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const pick = [...crypto.getRandomValues(new Uint32Array(11))].map((n) => chars[n % chars.length]).join('');
  return `${pick}k7`; // always has a letter and a number
}

export default function DoersPage() {
  const client = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState(null); // { kind, user }
  const doers = useQuery({ queryKey: ['doers', 'all'], queryFn: () => api('GET', '/users') });
  const close = () => setDialog(null);
  const saved = (message) => {
    client.invalidateQueries({ queryKey: ['doers'] });
    client.invalidateQueries({ queryKey: ['dashboard'] });
    close();
    toast(message);
  };
  const setActive = useMutation({
    mutationFn: ({ user, isActive }) => api('PATCH', `/users/${user.id}`, { isActive }),
    onSuccess: (_, { user, isActive }) => saved(`${user.name} ${isActive ? 'can sign in again' : 'was deactivated'}`),
    onError: (e) => toast(e.message, 'error'),
  });

  return (
    <div className="page">
      <div className="page-head">
        <h1>Doers</h1>
        <button className="btn" onClick={() => setDialog({ kind: 'form' })}><UserPlus size={15} aria-hidden />Add doer</button>
      </div>
      <Load query={doers}>
        {({ users }) => (!users.length
          ? <Empty title="No doers yet">Add the people who will be doing the work. They sign in with the email and password you set.</Empty>
          : (
            <div className="surface table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Email</th><th>Progress</th><th className="r">Completed</th><th>Last sign-in</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} className={u.isActive ? '' : 'inactive'}>
                      <td><span className="person"><Avatar name={u.name} />{u.name}{!u.isActive && ' (inactive)'}</span></td>
                      <td>{u.email}</td>
                      <td className="bar-cell"><ProgressBar counts={u} /></td>
                      <td className="r">{u.completed}/{u.completed + u.pending + u.inProgress}</td>
                      <td>{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never'}</td>
                      <td className="row-actions">
                        <button className="link" onClick={() => setDialog({ kind: 'form', user: u })}>Edit</button>
                        <button className="link" onClick={() => setDialog({ kind: 'password', user: u })}>Reset password</button>
                        {u.isActive
                          ? <button className="link late" onClick={() => setDialog({ kind: 'deactivate', user: u })}>Deactivate</button>
                          : <button className="link" onClick={() => setActive.mutate({ user: u, isActive: true })}>Reactivate</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </Load>
      {dialog?.kind === 'form' && <DoerForm user={dialog.user} onClose={close} onSaved={saved} />}
      {dialog?.kind === 'password' && <ResetForm user={dialog.user} onClose={close} onSaved={saved} />}
      {dialog?.kind === 'deactivate' && (
        <Confirm title={`Deactivate ${dialog.user.name}?`} action="Deactivate" busy={setActive.isPending} onClose={close}
          onConfirm={() => setActive.mutate({ user: dialog.user, isActive: false })}>
          They are signed out now and cannot sign in or be given new tasks.
          {dialog.user.pending + dialog.user.inProgress > 0 && ` They still have ${dialog.user.pending + dialog.user.inProgress} open tasks, which you can reassign.`} You can reactivate them at any time.
        </Confirm>
      )}
    </div>
  );
}

function PasswordField({ label, value, onChange }) {
  return (
    <Field label={label} hint="Share it with them privately. They choose their own when they next sign in.">
      <span className="with-button">
        <input required minLength={8} autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="btn" onClick={() => onChange(randomPassword())}>Generate</button>
      </span>
    </Field>
  );
}

function DoerForm({ user, onClose, onSaved }) {
  const [form, setForm] = useState({ name: user?.name ?? '', email: user?.email ?? '', password: '' });
  const save = useMutation({
    mutationFn: () => (user ? api('PATCH', `/users/${user.id}`, { name: form.name, email: form.email }) : api('POST', '/users', form)),
    onSuccess: () => onSaved(user ? 'Changes saved' : `${form.name} can now sign in`),
  });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <Dialog title={user ? 'Edit doer' : 'Add doer'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Full name"><input required minLength={2} maxLength={100} value={form.name} onChange={set('name')} /></Field>
        <Field label="Email"><input type="email" required maxLength={190} value={form.email} onChange={set('email')} /></Field>
        {!user && <PasswordField label="First password" value={form.password} onChange={(password) => setForm({ ...form, password })} />}
        {save.error && <p className="form-error" role="alert">{save.error.message}</p>}
        <footer className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={save.isPending}>{user ? 'Save changes' : 'Add doer'}</button>
        </footer>
      </form>
    </Dialog>
  );
}

function ResetForm({ user, onClose, onSaved }) {
  const [password, setPassword] = useState('');
  const save = useMutation({
    mutationFn: () => api('POST', `/users/${user.id}/reset-password`, { password }),
    onSuccess: () => onSaved(`Password reset for ${user.name}`),
  });
  return (
    <Dialog title={`Reset password for ${user.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <PasswordField label="Temporary password" value={password} onChange={setPassword} />
        {save.error && <p className="form-error" role="alert">{save.error.message}</p>}
        <footer className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={save.isPending}>Reset password</button>
        </footer>
      </form>
    </Dialog>
  );
}
