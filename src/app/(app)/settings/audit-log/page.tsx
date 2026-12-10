import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDateTime, pretty } from '@/lib/format';
import { Badge, Card, PageHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function AuditLogPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const logs = all<{
    id: string; action: string; entity: string; entity_id: string | null;
    detail_json: string; timestamp: string; user_name: string | null;
  }>(
    `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.workspace_id = ? OR (a.workspace_id IS NULL AND ? = 'super_admin')
     ORDER BY a.timestamp DESC LIMIT 200`, ws.id, ctx.role);

  return (
    <div>
      <PageHeader
        title="Audit log"
        subtitle="Every sensitive action is recorded: logins, record changes, exports, sends, role changes and platform admin access."
      />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead>
              <tr><th className="th">When</th><th className="th">User</th><th className="th">Action</th><th className="th">Entity</th><th className="th">Detail</th></tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t border-slate-100">
                  <td className="td text-xs">{fmtDateTime(l.timestamp, ws.timezone)}</td>
                  <td className="td text-xs">{l.user_name ?? 'system'}</td>
                  <td className="td"><Badge tone="navy">{pretty(l.action)}</Badge></td>
                  <td className="td text-xs">{pretty(l.entity)} <span className="text-slate-400">{l.entity_id ?? ''}</span></td>
                  <td className="td max-w-md truncate text-[11px] text-slate-500">{l.detail_json}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
