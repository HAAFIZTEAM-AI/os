import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDate, pretty } from '@/lib/format';
import { Card, PageHeader, StatusBadge } from '@/components/ui';
import { PatchSelect, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function AdminWorkspacesPage() {
  const ctx = await getSessionContext();
  if (!ctx) redirect('/login');
  if (ctx.role !== 'super_admin') redirect('/dashboard');

  const workspaces = all<{
    id: string; agency_name: string; slug: string; plan: string; status: string;
    timezone: string; created_at: string; member_count: number; lead_count: number;
  }>(
    `SELECT w.*, (SELECT COUNT(*) FROM memberships m WHERE m.workspace_id = w.id) AS member_count,
            (SELECT COUNT(*) FROM leads l WHERE l.workspace_id = w.id) AS lead_count
     FROM workspaces w ORDER BY w.created_at`);

  return (
    <div>
      <PageHeader
        title="Platform workspaces (Super Admin)"
        subtitle="Create, suspend and manage agency workspaces. All cross-workspace support access is logged in the audit trail."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="card overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Agency</th><th className="th">Plan</th><th className="th">Members</th>
                  <th className="th">Leads</th><th className="th">Created</th><th className="th">Status</th>
                </tr>
              </thead>
              <tbody>
                {workspaces.map((w) => (
                  <tr key={w.id} className="border-t border-slate-100">
                    <td className="td">
                      <div className="font-semibold text-navy">{w.agency_name}</div>
                      <div className="text-xs text-slate-400">/{w.slug} · {w.timezone}</div>
                    </td>
                    <td className="td"><StatusBadge status={w.plan} /></td>
                    <td className="td">{w.member_count}</td>
                    <td className="td">{w.lead_count}</td>
                    <td className="td text-xs">{fmtDate(w.created_at)}</td>
                    <td className="td">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={w.status} />
                        <PatchSelect
                          endpoint={`/api/admin/workspaces/${w.id}`}
                          field="status"
                          value={w.status}
                          label="Workspace status"
                          options={[{ value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }]}
                        />
                        <PatchSelect
                          endpoint={`/api/admin/workspaces/${w.id}`}
                          field="plan"
                          value={w.plan}
                          label="Plan"
                          options={[
                            { value: 'starter', label: 'Starter' },
                            { value: 'growth', label: 'Growth' },
                            { value: 'agency', label: 'Agency' },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Subscription billing is Phase 2 — plan status is managed manually here. Before public SaaS launch:
            security review, tenant-isolation testing, privacy policy, terms, data-processing terms and billing.
          </p>
        </div>

        <Card title="Create workspace">
          <QuickForm
            endpoint="/api/admin/workspaces"
            className="space-y-3"
            fields={[
              { name: 'agency_name', label: 'Agency name', required: true },
              { name: 'plan', label: 'Plan', type: 'select', options: [
                { value: 'starter', label: 'Starter' },
                { value: 'growth', label: 'Growth' },
                { value: 'agency', label: 'Agency' },
              ] },
              { name: 'timezone', label: 'Timezone', defaultValue: 'Europe/London' },
              { name: 'currency_default', label: 'Currency', type: 'select', options: [{ value: 'GBP', label: 'GBP' }, { value: 'USD', label: 'USD' }], defaultValue: 'GBP' },
            ]}
            submitLabel="Create workspace"
            successMessage="Workspace created with default pipeline stages"
          />
        </Card>
      </div>
    </div>
  );
}
