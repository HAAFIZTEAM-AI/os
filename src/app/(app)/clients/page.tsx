import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDate, money } from '@/lib/format';
import { Badge, Card, EmptyState, PageHeader, StatusBadge } from '@/components/ui';
import { PatchButton, PatchSelect, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function ClientsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const clients = all<{
    id: string; name: string; services: string; scope: string; promised_deadline: string | null;
    retainer_amount: number; currency: string; billing_cycle: string; status: string; company_name: string | null;
  }>(
    `SELECT c.*, l.company_name FROM clients c LEFT JOIN leads l ON l.id = c.lead_id
     WHERE c.workspace_id = ? ORDER BY c.created_at DESC`, ws.id);

  const items = all<{ id: string; client_id: string; title: string; status: string; due_at: string | null }>(
    'SELECT * FROM onboarding_items WHERE workspace_id = ? ORDER BY due_at', ws.id);
  const leads = all<{ id: string; company_name: string }>(
    'SELECT id, company_name FROM leads WHERE workspace_id = ? AND archived = 0 ORDER BY company_name', ws.id);

  return (
    <div>
      <PageHeader
        title="Clients / Onboarding"
        subtitle="Won deals become clients with an onboarding checklist: welcome → agreement → invoice → access → kickoff → delivery handoff."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {clients.length === 0 ? (
            <EmptyState title="No clients yet" hint="Win a deal on the pipeline (or create a client manually) to start onboarding." />
          ) : (
            clients.map((c) => {
              const checklist = items.filter((i) => i.client_id === c.id);
              const doneCount = checklist.filter((i) => i.status === 'done').length;
              return (
                <Card
                  key={c.id}
                  title={c.name}
                  actions={
                    <div className="flex items-center gap-2">
                      <Badge tone={c.billing_cycle === 'monthly' ? 'green' : 'slate'}>
                        {c.billing_cycle === 'none' ? 'one-time' : `${money(c.retainer_amount, c.currency)}/${c.billing_cycle}`}
                      </Badge>
                      <PatchSelect
                        endpoint={`/api/clients/${c.id}`}
                        field="status"
                        value={c.status}
                        label="Client status"
                        options={[
                          { value: 'onboarding', label: 'Onboarding' },
                          { value: 'active', label: 'Active' },
                          { value: 'paused', label: 'Paused' },
                          { value: 'churned', label: 'Churned' },
                        ]}
                      />
                    </div>
                  }
                >
                  <div className="text-xs text-slate-400">
                    {c.services || 'no services recorded'} · {c.billing_cycle === 'none' ? 'not counted in MRR' : `MRR ${money(c.retainer_amount, c.currency)}`}
                    {c.promised_deadline ? ` · promised deadline ${fmtDate(c.promised_deadline, ws.timezone)}` : ''}
                    {c.company_name ? ` · from lead: ${c.company_name}` : ''}
                  </div>
                  {c.scope && <p className="mt-2 text-sm text-slate-600">{c.scope}</p>}
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-500">Onboarding {doneCount}/{checklist.length}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100">
                      <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${checklist.length ? (doneCount / checklist.length) * 100 : 0}%` }} />
                    </div>
                    <ul className="mt-2 space-y-1">
                      {checklist.map((i) => (
                        <li key={i.id} className="flex items-center justify-between text-sm">
                          <span className={i.status === 'done' ? 'text-slate-400 line-through' : 'text-slate-700'}>{i.title}</span>
                          {i.status !== 'done' ? (
                            <PatchButton endpoint={`/api/onboarding/${i.id}`} body={{ status: 'done' }} label="✓ Mark done" />
                          ) : (
                            <StatusBadge status="done" />
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-3 rounded-lg bg-slate-50 p-2 text-xs text-slate-500">
                    <strong>Delivery handoff:</strong> {c.services || '—'} — scope: {c.scope || '—'} — deadline: {c.promised_deadline ? fmtDate(c.promised_deadline, ws.timezone) : '—'}
                  </div>
                </Card>
              );
            })
          )}
        </div>

        <Card title="Create client manually">
          <QuickForm
            endpoint="/api/clients"
            className="space-y-3"
            fields={[
              { name: 'name', label: 'Client name', required: true },
              { name: 'lead_id', label: 'Link to lead', type: 'select', options: [{ value: '', label: '— none —' }, ...leads.map((l) => ({ value: l.id, label: l.company_name }))] },
              { name: 'services', label: 'Sold services', placeholder: 'SEO, Web Design' },
              { name: 'scope', label: 'Agreed scope', type: 'textarea' },
              { name: 'promised_deadline', label: 'Promised deadline', type: 'date' },
              { name: 'retainer_amount', label: 'Retainer amount', type: 'number' },
              { name: 'currency', label: 'Currency', type: 'select', options: [{ value: 'GBP', label: 'GBP' }, { value: 'USD', label: 'USD' }], defaultValue: ws.currency_default },
              { name: 'billing_cycle', label: 'Billing cycle', type: 'select', options: [
                { value: 'none', label: 'None (one-time project — excluded from MRR)' },
                { value: 'monthly', label: 'Monthly retainer (counts as MRR)' },
                { value: 'quarterly', label: 'Quarterly' },
                { value: 'yearly', label: 'Yearly' },
              ] },
            ]}
            submitLabel="Create client + checklist"
            successMessage="Client created with onboarding checklist"
          />
        </Card>
      </div>
    </div>
  );
}
