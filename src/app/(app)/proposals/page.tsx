import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDate, money } from '@/lib/format';
import { Card, EmptyState, PageHeader, StatusBadge } from '@/components/ui';
import { DeleteButton, PatchSelect, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function ProposalsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const proposals = all<{
    id: string; version: number; amount: number; currency: string; status: string;
    file_url: string | null; sent_at: string | null; valid_until: string | null;
    deal_title: string; company_name: string | null;
  }>(
    `SELECT p.*, d.title AS deal_title, l.company_name FROM proposals p
     JOIN deals d ON d.id = p.deal_id LEFT JOIN leads l ON l.id = p.lead_id
     WHERE p.workspace_id = ? ORDER BY p.created_at DESC`, ws.id);
  const deals = all<{ id: string; title: string; amount: number; currency: string }>(
    'SELECT id, title, amount, currency FROM deals WHERE workspace_id = ? ORDER BY created_at DESC', ws.id);

  return (
    <div>
      <PageHeader
        title="Proposals"
        subtitle="Track draft → sent → accepted/rejected. PDF generation is a later phase; store a proposal URL/file link for now."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {proposals.length === 0 ? (
            <EmptyState title="No proposals yet" hint="Create one on the right from an existing deal." />
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr>
                    <th className="th">Proposal</th><th className="th">Amount</th><th className="th">Status</th>
                    <th className="th">Sent</th><th className="th">Valid until</th><th className="th"></th>
                  </tr>
                </thead>
                <tbody>
                  {proposals.map((p) => (
                    <tr key={p.id} className="border-t border-slate-100">
                      <td className="td">
                        <div className="font-semibold text-navy">{p.deal_title} <span className="text-xs text-slate-400">v{p.version}</span></div>
                        <div className="text-xs text-slate-400">{p.company_name ?? '—'}</div>
                        {p.file_url && <a className="text-xs text-brand hover:underline" href={p.file_url} target="_blank" rel="noreferrer">View file</a>}
                      </td>
                      <td className="td font-semibold">{money(p.amount, p.currency)}</td>
                      <td className="td">
                        <StatusBadge status={p.status} />
                        <div className="mt-1">
                          <PatchSelect
                            endpoint={`/api/proposals/${p.id}`}
                            field="status"
                            value={p.status}
                            label="Proposal status"
                            options={[
                              { value: 'draft', label: 'Draft' },
                              { value: 'sent', label: 'Sent' },
                              { value: 'viewed', label: 'Viewed' },
                              { value: 'accepted', label: 'Accepted' },
                              { value: 'rejected', label: 'Rejected' },
                              { value: 'expired', label: 'Expired' },
                            ]}
                          />
                        </div>
                      </td>
                      <td className="td text-xs">{fmtDate(p.sent_at, ws.timezone)}</td>
                      <td className="td text-xs">{fmtDate(p.valid_until, ws.timezone)}</td>
                      <td className="td text-right">
                        <DeleteButton endpoint={`/api/proposals/${p.id}`} confirmText="Delete proposal?" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <Card title="Create proposal">
          <QuickForm
            endpoint="/api/proposals"
            className="space-y-3"
            fields={[
              { name: 'deal_id', label: 'Deal', type: 'select', required: true, options: deals.map((d) => ({ value: d.id, label: `${d.title} (${money(d.amount, d.currency)})` })) },
              { name: 'amount', label: 'Amount', type: 'number' },
              { name: 'currency', label: 'Currency', type: 'select', options: [{ value: 'GBP', label: 'GBP' }, { value: 'USD', label: 'USD' }], defaultValue: ws.currency_default },
              { name: 'file_url', label: 'Proposal URL / file link' },
              { name: 'valid_until', label: 'Valid until', type: 'date' },
              { name: 'status', label: 'Status', type: 'select', options: [
                { value: 'draft', label: 'Draft' },
                { value: 'sent', label: 'Sent (triggers follow-up automation)' },
              ], defaultValue: 'draft' },
            ]}
            submitLabel="Create proposal"
            successMessage="Proposal created"
          />
        </Card>
      </div>
    </div>
  );
}
