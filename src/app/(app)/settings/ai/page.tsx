import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { get } from '@/lib/db';
import { providerName } from '@/lib/ai';
import { Card, PageHeader, StatCard } from '@/components/ui';
import { QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function AiSettingsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const setting = get<{ value: string }>("SELECT value FROM settings WHERE workspace_id = ? AND key = 'ai'", ws.id);
  const ai = setting ? JSON.parse(setting.value) as { approval_mode?: string } : {};

  return (
    <div>
      <PageHeader
        title="AI settings"
        subtitle="Provider abstraction: OpenAI (when OPENAI_API_KEY is set server-side) or the built-in local draft generator."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-5">
          <Card title="Data handling & compliance">
            <ul className="list-disc space-y-2 pl-5 text-sm text-slate-600">
              <li><strong>No invented metrics:</strong> audits and drafts never fabricate traffic, rankings, revenue or conversions — this is enforced in the provider prompt and the fallback generator.</li>
              <li><strong>Source labels:</strong> every finding shows its source URL or “manual review required”.</li>
              <li><strong>Human approval:</strong> AI output is a draft until a salesperson approves it. Emails always require approval before sending (<code>approval_mode: human</code>).</li>
              <li><strong>Minimal personal data:</strong> only the contact name, company and the observation you provide are used in prompts — never full contact lists.</li>
              <li><strong>API keys</strong> live in server-side environment variables (<code>OPENAI_API_KEY</code>, <code>OPENAI_MODEL</code>) — never in the frontend or the repository.</li>
              <li>Review your AI provider's data-processing terms before production use. UK GDPR/PECR obligations still apply.</li>
            </ul>
          </Card>
          <Card title="Approval mode">
            <QuickForm
              endpoint="/api/settings/ai"
              className="space-y-3"
              fields={[
                { name: 'approval_mode', label: 'Send approval mode', type: 'select', options: [
                  { value: 'human', label: 'Human approval required (default, recommended)' },
                  { value: 'auto_draft_only', label: 'Draft only — sending fully manual' },
                ], defaultValue: ai.approval_mode ?? 'human' },
                { name: 'default_template_category', label: 'Default template category', type: 'select', options: [
                  { value: 'initial_outreach', label: 'Initial outreach' },
                  { value: 'audit_followup', label: 'Audit follow-up' },
                ], defaultValue: 'initial_outreach' },
              ]}
              submitLabel="Save AI settings"
              successMessage="AI settings saved"
            />
          </Card>
        </div>
        <div className="space-y-3">
          <StatCard label="Active provider" value={providerName()} tone="navy" sub="server-side configuration" />
          <Card title="Switching providers">
            <p className="text-xs text-slate-500">
              Set <code>OPENAI_API_KEY</code> (and optionally <code>OPENAI_MODEL</code>) in the server environment
              to enable live OpenAI generation. Without a key, the deterministic local generator produces
              compliant drafts from user-supplied facts only — ideal for demos and for keeping costs at zero.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
