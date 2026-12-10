import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { providerName } from '@/lib/ai';
import { PageHeader } from '@/components/ui';
import { QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

const SETTINGS_LINKS = [
  { href: '/settings/users', label: 'Users & roles', desc: 'Invite team members, assign roles, reset passwords' },
  { href: '/settings/templates', label: 'Message templates', desc: 'Initial outreach, audit follow-up, meeting invite, proposal & no-response' },
  { href: '/settings/scoring', label: 'Lead scoring rules', desc: 'Configurable scoring: industry, website, budget fit, decision maker…' },
  { href: '/settings/ai', label: 'AI settings', desc: 'Provider status, approval mode and data-handling notes' },
  { href: '/settings/automations', label: 'Automations', desc: 'Trigger/action rules, pause/resume, execution logs' },
  { href: '/settings/audit-log', label: 'Audit log', desc: 'Who changed what, when — full compliance trail' },
];

export default async function SettingsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const emailSettings = JSON.parse(ws.email_settings_json || '{}') as Record<string, string>;
  const canManage = ['owner', 'super_admin'].includes(ctx.role);

  return (
    <div>
      <PageHeader title="Settings" subtitle={`Workspace configuration for ${ws.agency_name}`} />
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          {canManage ? (
            <div className="card p-4">
              <h2 className="mb-3 text-sm font-bold text-navy">Agency profile</h2>
              <QuickForm
                endpoint="/api/settings/workspace"
                className="space-y-3"
                fields={[
                  { name: 'agency_name', label: 'Agency name', required: true, defaultValue: ws.agency_name },
                  { name: 'timezone', label: 'Timezone (IANA)', defaultValue: ws.timezone, hint: 'Used for due dates, reminders and automation runs' },
                  { name: 'currency_default', label: 'Default currency', type: 'select', options: [{ value: 'GBP', label: 'GBP' }, { value: 'USD', label: 'USD' }], defaultValue: ws.currency_default },
                  { name: 'logo_url', label: 'Logo URL', defaultValue: ws.logo_url ?? '' },
                  { name: 'from_name', label: 'Email from name', defaultValue: emailSettings.from_name ?? '' },
                  { name: 'reply_to', label: 'Reply-to email', type: 'email', defaultValue: emailSettings.reply_to ?? '' },
                ]}
                submitLabel="Save profile"
                successMessage="Workspace updated"
              />
              <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-500">
                Email sending requires human approval by default (<code>approval_mode: human</code>) — see AI settings.
                Email provider integration is intentionally limited until the core CRM is stable.
              </div>
            </div>
          ) : (
            <div className="card p-4 text-sm text-slate-500">Only workspace owners can edit agency settings.</div>
          )}
        </div>

        <div className="space-y-3">
          {SETTINGS_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="card block p-4 transition-shadow hover:shadow-md">
              <div className="text-sm font-bold text-navy">{l.label}</div>
              <div className="mt-0.5 text-xs text-slate-400">{l.desc}</div>
            </Link>
          ))}
          <div className="card p-4">
            <div className="text-sm font-bold text-navy">Data export & deletion</div>
            <p className="mt-1 text-xs text-slate-500">
              Leads can be exported to CSV from the Leads page (permitted fields only). For workspace export,
              account deletion and retention policy, see <code>docs/HANDOVER.md</code>. Deleting a lead removes
              its contacts, activities, tasks, audits, outreach and deals permanently.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
