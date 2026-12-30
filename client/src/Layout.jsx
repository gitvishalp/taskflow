import { ChartNoAxesColumn, KeyRound, LayoutDashboard, ListTodo, LogOut, Plus, Send, Users } from './icons.js';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { useOpenTask } from './lib.js';
import { NotificationBell, useLiveUpdates } from './Notifications.jsx';
import { ChangePasswordForm } from './pages/LoginPage.jsx';
import TaskForm from './TaskForm.jsx';
import TaskPanel from './TaskPanel.jsx';
import { useToast } from './toast.jsx';
import { Avatar, Dialog } from './ui.jsx';

const NAV = {
  ADMIN: [['/', 'Dashboard', LayoutDashboard], ['/tasks', 'All tasks', ListTodo], ['/performance', 'Performance', ChartNoAxesColumn], ['/doers', 'Doers', Users]],
  USER: [['/', 'Dashboard', LayoutDashboard], ['/tasks', 'My tasks', ListTodo], ['/assigned', 'Assigned by me', Send]],
};

export default function Layout() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const [taskId, openTask] = useOpenTask();
  const [dialog, setDialog] = useState(null);
  useLiveUpdates();

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><img src="/favicon.svg" alt="" width="26" height="26" />TaskFlow</div>
        <nav aria-label="Main">
          {NAV[user.role].map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'}><Icon size={17} aria-hidden /><span>{label}</span></NavLink>
          ))}
        </nav>
        <div className="me">
          <Avatar name={user.name} size={30} />
          <div className="me-name"><strong>{user.name}</strong><span>{user.role === 'ADMIN' ? 'Admin' : 'Doer'}</span></div>
          <button className="icon-btn" title="Change password" aria-label="Change password" onClick={() => setDialog('password')}><KeyRound size={16} /></button>
          <button className="icon-btn" title="Sign out" aria-label="Sign out" onClick={() => logout().catch((e) => toast(e.message, 'error'))}><LogOut size={16} /></button>
        </div>
      </aside>
      <div className="main">
        <div className="topbar">
          <button className="btn primary" onClick={() => setDialog('task')}><Plus size={16} aria-hidden />New task</button>
          <NotificationBell />
        </div>
        <main><Outlet /></main>
      </div>
      {taskId && <TaskPanel key={taskId} id={taskId} onClose={() => openTask(null)} />}
      {dialog === 'task' && <TaskForm onClose={() => setDialog(null)} />}
      {dialog === 'password' && (
        <Dialog title="Change password" onClose={() => setDialog(null)}>
          <ChangePasswordForm onDone={() => { setDialog(null); toast('Password changed. Other devices were signed out.'); }} />
        </Dialog>
      )}
    </div>
  );
}
