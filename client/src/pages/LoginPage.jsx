import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../auth.jsx';
import { Field } from '../ui.jsx';

function AuthPage({ title, intro, children }) {
  return (
    <div className="auth-page">
      <div className="auth-box">
        <div className="brand"><img src="/favicon.svg" alt="" width="30" height="30" />TaskFlow</div>
        <h1>{title}</h1>
        <p className="muted">{intro}</p>
        {children}
      </div>
    </div>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const submit = useMutation({ mutationFn: () => login(email, password) });
  return (
    <AuthPage title="Sign in" intro="Use the email and password from your admin.">
      <form onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}>
        <Field label="Email"><input type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {submit.error && <p className="form-error" role="alert">{submit.error.message}</p>}
        <button className="btn primary wide" disabled={submit.isPending}>{submit.isPending ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </AuthPage>
  );
}

export function ChangePasswordForm({ onDone }) {
  const { changePassword } = useAuth();
  const [form, setForm] = useState({ current: '', next: '', again: '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = useMutation({
    mutationFn: async () => {
      if (form.next !== form.again) throw new Error('The new passwords do not match');
      await changePassword(form.current, form.next);
    },
    onSuccess: onDone,
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}>
      <Field label="Current password"><input type="password" required autoFocus autoComplete="current-password" value={form.current} onChange={set('current')} /></Field>
      <Field label="New password" hint="At least 8 characters, with a letter and a number."><input type="password" required minLength={8} autoComplete="new-password" value={form.next} onChange={set('next')} /></Field>
      <Field label="New password again"><input type="password" required autoComplete="new-password" value={form.again} onChange={set('again')} /></Field>
      {submit.error && <p className="form-error" role="alert">{submit.error.message}</p>}
      <button className="btn primary wide" disabled={submit.isPending}>Save password</button>
    </form>
  );
}

export function ChooseOwnPassword() {
  const { logout } = useAuth();
  return (
    <AuthPage title="Choose your own password" intro="Your admin set the current one. Pick a new one only you know.">
      <ChangePasswordForm />
      <button className="link" onClick={logout}>Sign out</button>
    </AuthPage>
  );
}
