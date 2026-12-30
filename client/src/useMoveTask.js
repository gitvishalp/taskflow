import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './api.js';
import { useToast } from './toast.jsx';

/**
 * Changes a task's status. The card moves at once and goes back if the server refuses.
 * Board columns are cached under ['tasks', 'column', status, filters].
 */
export function useMoveTask() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ task, status }) => api('PATCH', `/tasks/${task.id}/status`, { status }),
    onMutate: async ({ task, status }) => {
      const detailKey = ['task', String(task.id)];
      await Promise.all([client.cancelQueries({ queryKey: ['tasks'] }), client.cancelQueries({ queryKey: detailKey })]);
      const before = [...client.getQueriesData({ queryKey: ['tasks', 'column'] }), [detailKey, client.getQueryData(detailKey)]];
      const moved = { ...task, status, completedAt: status === 'COMPLETED' ? new Date().toISOString() : null };
      const columns = before.slice(0, -1).filter(([, data]) => data);
      const has = (data) => data.pages.some((p) => p.tasks.some((t) => t.id === task.id));
      for (const [key, data] of columns.filter(([k, d]) => k[2] === task.status && has(d))) {
        client.setQueryData(key, {
          ...data, pages: data.pages.map((p) => ({ ...p, total: p.total - 1, tasks: p.tasks.filter((t) => t.id !== task.id) })),
        });
        const targetKey = ['tasks', 'column', status, key[3]];
        client.setQueryData(targetKey, (d) => d && {
          ...d, pages: d.pages.map((p, i) => ({ ...p, total: p.total + 1, tasks: i ? p.tasks : [moved, ...p.tasks] })),
        });
      }
      client.setQueryData(detailKey, (d) => d && { ...d, task: { ...d.task, ...moved } });
      return before;
    },
    onError: (err, vars, before) => {
      before?.forEach(([key, data]) => data && client.setQueryData(key, data));
      toast(err.status === 404 ? 'This task was deleted or moved to someone else.' : err.message, 'error');
    },
    onSettled: () => {
      for (const key of ['tasks', 'task', 'dashboard', 'doers']) client.invalidateQueries({ queryKey: [key] });
    },
  });
}
