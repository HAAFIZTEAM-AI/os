import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { listAuditLogs } from '@/lib/data';
import { fmtDateTime, pretty } from '@/lib/format';
import { Badge, Card, PageHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function AuditLogPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const logs = (await listAuditLogs(ws.id, ctx.role === 'super_admin')).map((l) => ({
    id: l.id, action: l.action, entity: l.entity, entity_id: l.entity_id,
    detail_json: typeof l.detail_json === 'string' ? l.detail_json : JSON.stringify(l.detail_json),
    timestamp: l.timestamp, user_name: l.user_name,
  }));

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
