import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDateTime, pretty } from '@/lib/format';
import { Badge, Card, PageHeader, StatusBadge } from '@/components/ui';
import { PatchButton, PostButton, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function AutomationsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const rules = all<{
    id: string; name: string; trigger: string; conditions_json: string; actions_json: string;
    delay_seconds: number; active: number;
  }>('SELECT * FROM automation_rules WHERE workspace_id = ? ORDER BY created_at', ws.id);
  const runs = all<{
    id: string; status: string; attempts: number; result_summary: string | null; error_log: string | null;
    started_at: string; record_type: string; rule_name: string;
  }>(
    `SELECT r.*, a.name AS rule_name FROM automation_runs r
     JOIN automation_rules a ON a.id = r.rule_id
     WHERE r.workspace_id = ? ORDER BY r.started_at DESC LIMIT 30`, ws.id);

  return (
    <div>
      <PageHeader
        title="Automation engine"
        subtitle="Trigger → conditions → actions, with delays, pause/resume and execution logs. Duplicate jobs prevented via idempotency keys; retries capped at 3."
        actions={<PostButton endpoint="/api/automations/sweep" label="Run due-check now" className="btn-secondary" />}
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {rules.map((r) => {
            const conditions = JSON.parse(r.conditions_json) as { field: string; operator: string; value: string }[];
            const actions = JSON.parse(r.actions_json) as { type: string }[];
            return (
              <Card
                key={r.id}
                title={r.name}
                actions={
                  <div className="flex items-center gap-2">
                    <Badge tone={r.active ? 'green' : 'slate'}>{r.active ? 'Active' : 'Paused'}</Badge>
                    <PatchButton
                      endpoint={`/api/automations/${r.id}`}
                      body={{ active: !r.active }}
                      label={r.active ? 'Pause' : 'Resume'}
                    />
                  </div>
                }
              >
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone="blue">Trigger: {pretty(r.trigger)}</Badge>
                  {conditions.map((c, i) => (
                    <Badge key={i} tone="amber">{pretty(c.field)} {pretty(c.operator)} {c.value || '✓'}</Badge>
                  ))}
                  <span className="text-slate-300">→</span>
                  {actions.map((a, i) => (
                    <Badge key={i} tone="navy">{pretty(a.type)}</Badge>
                  ))}
                </div>
                <div className="mt-2 text-[11px] text-slate-400">
                  Emails are never auto-sent: the engine only creates drafts that require human approval.
                  Timezone: {ws.timezone}. Delay: {r.delay_seconds}s.
                </div>
              </Card>
            );
          })}
          {rules.length === 0 && <Card><p className="text-sm text-slate-400">No automation rules yet.</p></Card>}
        </div>

        <div className="space-y-5">
          <Card title="Create rule (simple)">
            <QuickForm
              endpoint="/api/automations"
              className="space-y-3"
              fields={[
                { name: 'name', label: 'Rule name', required: true },
                { name: 'trigger', label: 'Trigger', type: 'select', options: [
                  { value: 'lead_created', label: 'Lead created' },
                  { value: 'lead_status_changed', label: 'Lead status changed' },
                  { value: 'audit_approved', label: 'Audit approved' },
                  { value: 'outreach_logged', label: 'Outreach logged / no reply' },
                  { value: 'meeting_booked', label: 'Meeting booked' },
                  { value: 'proposal_sent', label: 'Proposal sent' },
                  { value: 'deal_won', label: 'Deal won' },
                  { value: 'invoice_due', label: 'Invoice due & unpaid' },
                ] },
                { name: 'cond_field', label: 'Condition field (optional)', type: 'select', options: [
                  { value: '', label: '— no condition —' },
                  { value: 'status', label: 'Status' },
                  { value: 'source', label: 'Source' },
                  { value: 'no_reply', label: 'No reply' },
                ] },
                { name: 'cond_operator', label: 'Operator', type: 'select', options: [
                  { value: 'equals', label: 'Equals' },
                  { value: 'contains', label: 'Contains' },
                  { value: 'days_passed', label: 'Days passed ≥' },
                ] },
                { name: 'cond_value', label: 'Condition value', placeholder: 'e.g. qualified' },
                { name: 'action_type', label: 'Action', type: 'select', options: [
                  { value: 'create_task', label: 'Create task' },
                  { value: 'notify', label: 'Notify owner' },
                  { value: 'create_outreach_draft', label: 'Create outreach draft (needs approval)' },
                  { value: 'create_followup_task', label: 'Create follow-up task' },
                  { value: 'create_onboarding_checklist', label: 'Create client + onboarding checklist' },
                  { value: 'update_deal_stage', label: 'Update deal stage' },
                ] },
              ]}
              submitLabel="Create rule"
              successMessage="Rule created"
            />
            <p className="mt-2 text-[11px] text-slate-400">
              Complex multi-action rules can be configured in <code>automation_rules.actions_json</code> —
              see docs/USER_GUIDE.md. The 8 starter workflows are already seeded.
            </p>
          </Card>

          <Card title="Execution log">
            <ul className="space-y-2">
              {runs.map((r) => (
                <li key={r.id} className="rounded-lg border border-slate-100 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-navy">{r.rule_name}</div>
                      <div className="text-[11px] text-slate-400">{r.record_type} · {fmtDateTime(r.started_at, ws.timezone)} · attempts {r.attempts}</div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">{r.result_summary || r.error_log || ''}</div>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                </li>
              ))}
              {runs.length === 0 && <li className="text-sm text-slate-400">No runs yet — create or update a record to trigger one.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
