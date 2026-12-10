import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDate, pretty } from '@/lib/format';
import { Badge, Card, PageHeader, StatusBadge } from '@/components/ui';
import { PatchSelect, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function UsersSettingsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const users = all<{ id: string; name: string; email: string; role: string; status: string; joined_at: string }>(
    `SELECT u.id, u.name, u.email, m.role, m.status, m.created_at AS joined_at
     FROM users u JOIN memberships m ON m.user_id = u.id
     WHERE m.workspace_id = ? ORDER BY m.created_at`, ws.id);

  return (
    <div>
      <PageHeader title="Users & roles" subtitle="Roles: owner (agency admin), manager, executive, analyst (read-only)." />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="card overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr><th className="th">Member</th><th className="th">Role</th><th className="th">Joined</th><th className="th">Status</th></tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-t border-slate-100">
                    <td className="td">
                      <div className="font-semibold text-navy">{u.name}</div>
                      <div className="text-xs text-slate-400">{u.email}</div>
                    </td>
                    <td className="td">
                      <PatchSelect
                        endpoint={`/api/users/${u.id}`}
                        field="role"
                        value={u.role}
                        label="Role"
                        options={[
                          { value: 'owner', label: 'Owner / Admin' },
                          { value: 'manager', label: 'Sales Manager' },
                          { value: 'executive', label: 'Sales Executive' },
                          { value: 'analyst', label: 'Read-only / Analyst' },
                        ]}
                      />
                    </td>
                    <td className="td text-xs">{fmtDate(u.joined_at, ws.timezone)}</td>
                    <td className="td">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={u.status} />
                        {u.status === 'active' && u.id !== ctx.user.id ? (
                          <PatchSelect
                            endpoint={`/api/users/${u.id}`}
                            field="status"
                            value={u.status}
                            label="Membership status"
                            options={[{ value: 'active', label: 'Active' }, { value: 'disabled', label: 'Disabled' }]}
                          />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <Card title="Invite a team member">
          <QuickForm
            endpoint="/api/users"
            className="space-y-3"
            fields={[
              { name: 'name', label: 'Full name', required: true },
              { name: 'email', label: 'Email', type: 'email', required: true },
              { name: 'role', label: 'Role', type: 'select', options: [
                { value: 'manager', label: 'Sales Manager' },
                { value: 'executive', label: 'Sales Executive' },
                { value: 'analyst', label: 'Read-only / Analyst' },
                { value: 'owner', label: 'Owner / Admin' },
              ], defaultValue: 'executive' },
            ]}
            submitLabel="Create user"
            successMessage="User created — the temporary password appears in the API response (share it securely). In production, use the invite email flow."
          />
          <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-500">
            <strong>Role limits:</strong> analysts are read-only; executives work leads/outreach; managers also
            manage templates, automations and finance; owners manage users and settings. Platform super admin
            access is separate and audited.
          </div>
        </Card>
      </div>
    </div>
  );
}
