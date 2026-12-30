import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell } from './icons.js';
import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, freshToken, queryString, refresh } from './api.js';
import { timeAgo, useOpenTask } from './lib.js';
import { useToast } from './toast.jsx';
import { Avatar } from './ui.jsx';

/** Keeps the screen current and pops up this user's notifications as they happen. */
export function useLiveUpdates() {
  const client = useQueryClient();
  const toast = useToast();
  const [, openTask] = useOpenTask();
  const open = useRef(openTask);
  useEffect(() => { open.current = openTask; });

  useEffect(() => {
    let timer; let retry; let wasConnected = false;
    const socket = io({
      auth: (cb) => freshToken().then((token) => cb({ token }), () => cb({})),
    });
    socket.on('connect', () => {
      if (wasConnected) client.invalidateQueries(); // catch up on anything missed while offline
      wasConnected = true;
    });
    // The server closes the connection when the token expires or the account changes.
    // Refreshing either gets a new token or signs the user out.
    const reconnect = () => {
      clearTimeout(retry);
      retry = setTimeout(() => refresh().catch(() => {}).then(() => socket.connect()), 2000);
    };
    socket.on('disconnect', (reason) => { if (reason === 'io server disconnect') reconnect(); });
    socket.on('connect_error', () => { if (!socket.active) reconnect(); });

    socket.on('notification', (n) => {
      client.invalidateQueries({ queryKey: ['notifications'] });
      toast(n.message, 'notification', { onClick: n.taskId ? () => open.current(n.taskId) : undefined });
    });
    socket.on('tasks:changed', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const key of ['tasks', 'task', 'dashboard', 'doers']) client.invalidateQueries({ queryKey: [key] });
      }, 250);
    });
    return () => {
      clearTimeout(timer);
      clearTimeout(retry);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [client, toast]);
}

export function NotificationBell() {
  const client = useQueryClient();
  const [, openTask] = useOpenTask();
  const [shown, setShown] = useState(false);
  const box = useRef(null);
  const list = useInfiniteQuery({
    queryKey: ['notifications'],
    queryFn: ({ pageParam }) => api('GET', `/notifications${queryString({ before: pageParam })}`),
    initialPageParam: null,
    getNextPageParam: (last) => (last.notifications.length === 30 ? last.notifications.at(-1).id : undefined),
  });
  const done = { onSettled: () => client.invalidateQueries({ queryKey: ['notifications'] }) };
  const readOne = useMutation({ mutationFn: (id) => api('POST', `/notifications/${id}/read`), ...done });
  const readAll = useMutation({ mutationFn: () => api('POST', '/notifications/read-all'), ...done });

  useEffect(() => {
    if (!shown) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !box.current.contains(e.target)) setShown(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [shown]);

  const unread = list.data?.pages[0].unread ?? 0;
  const items = list.data?.pages.flatMap((p) => p.notifications) ?? [];
  return (
    <div className="bell" ref={box}>
      <button className="icon-btn" aria-expanded={shown} aria-label={`Notifications, ${unread} unread`} onClick={() => setShown(!shown)}>
        <Bell size={19} />
        {unread > 0 && <span className="count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {shown && (
        <div className="bell-list" role="region" aria-label="Notifications">
          <header>
            <h2>Notifications</h2>
            {unread > 0 && <button className="link" onClick={() => readAll.mutate()}>Mark all read</button>}
          </header>
          <ul>
            {items.map((n) => (
              <li key={n.id}>
                <button className={n.isRead ? '' : 'unread'} onClick={() => {
                  if (!n.isRead) readOne.mutate(n.id);
                  if (n.taskId) { openTask(n.taskId); setShown(false); }
                }}>
                  <Avatar name={n.actorName} size={28} />
                  <span><span className="msg">{n.message}</span><time>{timeAgo(n.createdAt)}</time></span>
                </button>
              </li>
            ))}
          </ul>
          {!items.length && <p className="muted pad">Nothing yet. You will hear about new tasks, changes and comments here.</p>}
          {list.hasNextPage && <button className="link pad" onClick={() => list.fetchNextPage()}>Show older</button>}
        </div>
      )}
    </div>
  );
}
