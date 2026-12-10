import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { pretty } from '@/lib/format';
import { Card, PageHeader } from '@/components/ui';
import { QuickForm } from '@/components/client/crud';
import { TemplateEditor } from '@/components/client/template-editor';

export const dynamic = 'force-dynamic';

export default async function TemplatesPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const templates = all<{ id: string; name: string; category: string; channel: string; subject: string; body: string }>(
    'SELECT * FROM templates WHERE workspace_id = ? ORDER BY category, name', ws.id);

  const byCategory = new Map<string, typeof templates>();
  for (const t of templates) {
    if (!byCategory.has(t.category)) byCategory.set(t.category, []);
    byCategory.get(t.category)!.push(t);
  }

  return (
    <div>
      <PageHeader
        title="Message templates"
        subtitle="MVP categories: initial outreach, audit follow-up, meeting invite, proposal follow-up, no-response follow-up."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {[...byCategory.entries()].map(([cat, list]) => (
            <Card key={cat} title={pretty(cat)}>
              <div className="space-y-3">
                {list.map((t) => <TemplateEditor key={t.id} template={t} />)}
              </div>
            </Card>
          ))}
        </div>
        <Card title="New template">
          <QuickForm
            endpoint="/api/templates"
            className="space-y-3"
            fields={[
              { name: 'name', label: 'Name', required: true },
              { name: 'category', label: 'Category', type: 'select', options: [
                { value: 'initial_outreach', label: 'Initial outreach' },
                { value: 'audit_followup', label: 'Audit follow-up' },
                { value: 'meeting_invite', label: 'Meeting invitation' },
                { value: 'proposal_followup', label: 'Proposal follow-up' },
                { value: 'no_response', label: 'No-response follow-up' },
                { value: 'custom', label: 'Custom' },
              ] },
              { name: 'subject', label: 'Subject' },
              { name: 'body', label: 'Body', type: 'textarea', hint: 'Include sender identity and a simple opt-out line in marketing messages.' },
            ]}
            submitLabel="Create template"
            successMessage="Template created"
          />
        </Card>
      </div>
    </div>
  );
}
