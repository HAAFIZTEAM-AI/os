import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import type { Task } from '@/lib/types';
import { fmtDate, relDays } from '@/lib/format';
import { Badge, Card, EmptyState, PageHeader, StatusBadge } from '@/components/ui';
import { DeleteButton, PatchButton, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function TasksPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const today = new Date().toISOString().slice(0, 10);

  const rows = all<Task & { company_name: string | null; assignee_name: string | null }>(
    `SELECT t.*, l.company_name, u.name AS assignee_name FROM tasks t
     LEFT JOIN leads l ON l.id = t.lead_id LEFT JOIN users u ON u.id = t.assigned_to
     WHERE t.workspace_id = ? ORDER BY t.status = 'done', t.due_at`, ws.id);

  const overdue = rows.filter((t) => t.status === 'open' && t.due_at && t.due_at.slice(0, 10) < today);
  const dueToday = rows.filter((t) => t.status === 'open' && t.due_at?.slice(0, 10) === today);
  const upcoming = rows.filter((t) => t.status === 'open' && (!t.due_at || t.due_at.slice(0, 10) > today));
  const done = rows.filter((t) => t.status !== 'open');

  type TaskRow = Task & { company_name: string | null; assignee_name: string | null };

  const users = all<{ id: string; name: string }>(
    `SELECT u.id, u.name FROM users u JOIN memberships m ON m.user_id = u.id
     WHERE m.workspace_id = ? AND m.status = 'active'`, ws.id);
  const leads = all<{ id: string; company_name: string }>(
    'SELECT id, company_name FROM leads WHERE workspace_id = ? AND archived = 0 ORDER BY company_name', ws.id);

  function TaskList({ items, title }: { items: TaskRow[]; title: string }) {
    return (
      <Card title={`${title} (${items.length})`}>
        {items.length === 0 ? (
          <EmptyState title="Nothing here" />
        ) : (
          <ul className="space-y-2">
            {items.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-100 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-navy">{t.title}</div>
                  <div className="text-xs text-slate-400">
                    {t.company_name ?? 'General'} · {t.assignee_name ?? 'unassigned'} ·
                    due {fmtDate(t.due_at, ws.timezone)} ({relDays(t.due_at)})
                    {t.source === 'automation' ? ' · automation' : ''}
                  </div>
                </div>
                <Badge tone={t.priority === 'high' ? 'rose' : t.priority === 'medium' ? 'amber' : 'slate'}>{t.priority}</Badge>
                {t.status === 'open' ? (
                  <PatchButton endpoint={`/api/tasks/${t.id}`} body={{ status: 'done' }} label="✓ Done" className="btn-primary py-1 text-xs" />
                ) : (
                  <StatusBadge status={t.status} />
                )}
                <DeleteButton endpoint={`/api/tasks/${t.id}`} confirmText={`Delete task "${t.title}"?`} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    );
  }

  return (
    <div>
      <PageHeader title="Follow-ups / Tasks" subtitle="Due today, overdue, upcoming and completed — including automation-generated follow-ups." />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5">
          <TaskList items={overdue} title="Overdue" />
          <TaskList items={dueToday} title="Due today" />
        </div>
        <div className="space-y-5">
          <TaskList items={upcoming} title="Upcoming" />
        </div>
        <div className="space-y-5">
          <Card title="Create task">
            <QuickForm
              endpoint="/api/tasks"
              fields={[
                { name: 'title', label: 'Title', required: true, placeholder: 'Follow up with…' },
                { name: 'due_at', label: 'Due date', type: 'date' },
                { name: 'priority', label: 'Priority', type: 'select', options: [
                  { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' },
                ], defaultValue: 'medium' },
                { name: 'assigned_to', label: 'Assign to', type: 'select', options: users.map((u) => ({ value: u.id, label: u.name })) },
                { name: 'lead_id', label: 'Related lead', type: 'select', options: [{ value: '', label: '— none —' }, ...leads.map((l) => ({ value: l.id, label: l.company_name }))] },
                { name: 'description', label: 'Description', type: 'textarea' },
              ]}
              submitLabel="Create task"
              successMessage="Task created"
            />
          </Card>
          <TaskList items={done.slice(0, 8)} title="Recently completed" />
        </div>
      </div>
    </div>
  );
}
