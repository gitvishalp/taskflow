import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from './icons.js';
import { useState } from 'react';
import { api } from './api.js';
import { STATUSES, TYPES, formatDateTime, isOverdue, timeAgo } from './lib.js';
import TaskForm from './TaskForm.jsx';
import { useToast } from './toast.jsx';
import { Avatar, Confirm, Dialog, Empty, Load, Priority } from './ui.jsx';
import { useMoveTask } from './useMoveTask.js';

export default function TaskPanel({ id, onClose }) {
  const client = useQueryClient();
  const toast = useToast();
  const move = useMoveTask();
  const [mode, setMode] = useState(null);
  const [comment, setComment] = useState('');
  const detail = useQuery({ queryKey: ['task', String(id)], queryFn: () => api('GET', `/tasks/${encodeURIComponent(id)}`) });

  const addComment = useMutation({
    mutationFn: () => api('POST', `/tasks/${id}/comments`, { body: comment }),
    onSuccess: () => {
      setComment('');
      client.invalidateQueries({ queryKey: ['task', String(id)] });
      client.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (e) => toast(e.message, 'error'),
  });
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/tasks/${id}`),
    onSuccess: () => {
      onClose();
      for (const key of ['tasks', 'dashboard', 'doers']) client.invalidateQueries({ queryKey: [key] });
      toast('Task deleted');
    },
    onError: (e) => { setMode(null); toast(e.message, 'error'); },
  });

  if (detail.error && [400, 404].includes(detail.error.status)) {
    return (
      <Dialog title="Task unavailable" side onClose={onClose}>
        <Empty title="You can no longer open this task">It was deleted or moved to someone else.</Empty>
      </Dialog>
    );
  }

  return (
    <Dialog title={detail.data?.task.title ?? 'Task'} side onClose={onClose}>
      <Load query={detail}>
        {({ task, comments, activity }) => (
          <>
            <div className="segmented" role="group" aria-label="Status">
              {Object.entries(STATUSES).map(([s, label]) => (
                <button key={s} className={`${s} ${task.status === s ? 'on' : ''}`} aria-pressed={task.status === s}
                  onClick={() => task.status !== s && move.mutate({ task, status: s })}><i />{label}</button>
              ))}
            </div>
            <dl className="facts">
              <dt>Assigned to</dt><dd><Avatar name={task.assigneeName} size={20} />{task.assigneeName}</dd>
              <dt>Created by</dt><dd><Avatar name={task.creatorName} size={20} />{task.creatorName}</dd>
              <dt>Deadline</dt><dd className={isOverdue(task) ? 'late' : ''}>{formatDateTime(task.deadline)}{isOverdue(task) && ' (overdue)'}</dd>
              {task.completedAt && <><dt>Completed</dt><dd>{formatDateTime(task.completedAt)}</dd></>}
              <dt>Priority</dt><dd><Priority value={task.priority} /></dd>
              <dt>Type</dt><dd>{TYPES[task.type] ?? task.type}</dd>
            </dl>
            {task.description && <p className="description">{task.description}</p>}
            {task.canEdit && (
              <div className="actions">
                <button className="btn small" onClick={() => setMode('edit')}><Pencil size={14} aria-hidden />Edit</button>
                <button className="btn small quiet-danger" onClick={() => setMode('delete')}><Trash2 size={14} aria-hidden />Delete</button>
              </div>
            )}
            <section>
              <h3>Comments</h3>
              {comments.map((c) => (
                <div className="comment" key={c.id}>
                  <Avatar name={c.userName} size={26} />
                  <div><strong>{c.userName}</strong> <time title={formatDateTime(c.createdAt)}>{timeAgo(c.createdAt)}</time><p>{c.body}</p></div>
                </div>
              ))}
              <form className="comment-form" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) addComment.mutate(); }}>
                <textarea rows={2} maxLength={2000} placeholder="Write a comment" aria-label="Write a comment" value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form.requestSubmit(); }} />
                <button className="btn primary small" disabled={!comment.trim() || addComment.isPending}>Comment</button>
              </form>
            </section>
            <section>
              <h3>History</h3>
              <ul className="history">
                {activity.map((a) => <li key={a.id}><span><strong>{a.actorName}</strong> {a.message}</span><time title={formatDateTime(a.createdAt)}>{timeAgo(a.createdAt)}</time></li>)}
              </ul>
            </section>
            {mode === 'edit' && <TaskForm task={task} onClose={() => setMode(null)} />}
            {mode === 'delete' && (
              <Confirm title="Delete this task?" action="Delete task" busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setMode(null)}>
                “{task.title}”, its comments and its history will be removed for everyone. It will also stop counting in performance.
              </Confirm>
            )}
          </>
        )}
      </Load>
    </Dialog>
  );
}
