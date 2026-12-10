import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { pretty } from '@/lib/format';
import { Badge, Card, PageHeader, StatusBadge } from '@/components/ui';
import { DeleteButton, PatchButton, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function ScoringPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const rules = all<{ id: string; name: string; field: string; operator: string; value: string; points: number; active: number }>(
    'SELECT * FROM scoring_rules WHERE workspace_id = ? ORDER BY created_at', ws.id);

  return (
    <div>
      <PageHeader
        title="Lead scoring rules"
        subtitle="Score is recomputed on every lead save. Clamp: 0–100. Suggested fields: industry, website, budget_fit, decision_maker_identified, company_type, source."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="card overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr><th className="th">Rule</th><th className="th">Condition</th><th className="th">Points</th><th className="th">State</th><th className="th"></th></tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="td font-semibold text-navy">{r.name}</td>
                    <td className="td text-xs">
                      <Badge>{pretty(r.field)}</Badge> <Badge tone="blue">{pretty(r.operator)}</Badge> {r.value ? <Badge tone="slate">{r.value}</Badge> : null}
                    </td>
                    <td className="td font-semibold">+{r.points}</td>
                    <td className="td"><StatusBadge status={r.active ? 'active' : 'draft'} /></td>
                    <td className="td text-right">
                      <div className="flex justify-end gap-1">
                        <PatchButton
                          endpoint={`/api/scoring-rules/${r.id}`}
                          body={{ active: !r.active }}
                          label={r.active ? 'Disable' : 'Enable'}
                        />
                        <DeleteButton endpoint={`/api/scoring-rules/${r.id}`} confirmText={`Delete rule "${r.name}"?`} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <Card title="Add scoring rule">
          <QuickForm
            endpoint="/api/scoring-rules"
            className="space-y-3"
            fields={[
              { name: 'name', label: 'Rule name', required: true, placeholder: 'Target industry' },
              { name: 'field', label: 'Field', type: 'select', options: [
                { value: 'industry', label: 'Industry' },
                { value: 'website', label: 'Has website' },
                { value: 'budget_fit', label: 'Budget fit' },
                { value: 'decision_maker_identified', label: 'Decision maker identified' },
                { value: 'company_type', label: 'Company type' },
                { value: 'source', label: 'Lead source' },
              ] },
              { name: 'operator', label: 'Operator', type: 'select', options: [
                { value: 'equals', label: 'Equals' },
                { value: 'contains', label: 'Contains' },
                { value: 'in', label: 'In (comma separated)' },
                { value: 'not_empty', label: 'Not empty' },
              ] },
              { name: 'value', label: 'Value', placeholder: 'ecommerce,saas' },
              { name: 'points', label: 'Points', type: 'number', defaultValue: '10' },
            ]}
            submitLabel="Add rule"
            successMessage="Rule added"
          />
        </Card>
      </div>
    </div>
  );
}
