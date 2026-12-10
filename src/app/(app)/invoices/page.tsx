import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all, get } from '@/lib/db';
import { fmtDate, money, moneySplit, monthKey, monthLabel, relDays } from '@/lib/format';
import { Card, EmptyState, PageHeader, StatCard, StatusBadge } from '@/components/ui';
import { DeleteButton, PatchSelect, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function InvoicesPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const today = new Date().toISOString().slice(0, 10);

  const invoices = all<{
    id: string; invoice_number: string; amount: number; currency: string; issue_date: string | null;
    due_date: string | null; status: string; paid_at: string | null; payment_reference: string | null;
    is_recurring_retainer: number; client_name: string;
  }>(
    `SELECT i.*, c.name AS client_name FROM invoices i JOIN clients c ON c.id = i.client_id
     WHERE i.workspace_id = ? ORDER BY i.due_date DESC`, ws.id);
  const clients = all<{ id: string; name: string }>(
    'SELECT id, name FROM clients WHERE workspace_id = ? ORDER BY name', ws.id);

  // Auto-flag overdue (mirrors the automation sweep).
  const outstanding: Record<string, number> = {};
  const collected: Record<string, number> = {};
  const overdueAmt: Record<string, number> = {};
  for (const i of invoices) {
    if (i.status === 'paid') collected[i.currency] = (collected[i.currency] || 0) + i.amount;
    if (i.status === 'unpaid' || i.status === 'overdue') {
      outstanding[i.currency] = (outstanding[i.currency] || 0) + i.amount;
      if (i.due_date && i.due_date < today) overdueAmt[i.currency] = (overdueAmt[i.currency] || 0) + i.amount;
    }
  }
  const mrr: Record<string, number> = {};
  for (const c of all<{ currency: string; retainer_amount: number }>(
    `SELECT currency, retainer_amount FROM clients WHERE workspace_id = ? AND status = 'active'
     AND billing_cycle IN ('monthly','quarterly','yearly')`, ws.id)) {
    mrr[c.currency] = (mrr[c.currency] || 0) + c.retainer_amount;
  }
  const forecast: Record<string, number> = {};
  for (const d of all<{ currency: string; amount: number }>(
    "SELECT currency, amount FROM deals WHERE workspace_id = ? AND stage NOT IN ('Won','Lost')", ws.id)) {
    forecast[d.currency] = (forecast[d.currency] || 0) + d.amount;
  }

  return (
    <div>
      <PageHeader
        title="Invoices / Payments (sales-side)"
        subtitle="This is NOT full accounting — manual invoice & payment tracking for sales revenue. GBP and USD shown separately (no live FX)."
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Cash collected" value={moneySplit(collected)} tone="navy" sub="paid invoices only" />
        <StatCard label="Outstanding" value={moneySplit(outstanding)} sub={`overdue: ${moneySplit(overdueAmt)}`} />
        <StatCard label="MRR" value={moneySplit(mrr)} sub="active recurring retainers (one-time projects excluded)" />
        <StatCard label="Open deal forecast" value={moneySplit(forecast)} tone="brand" sub="estimated value of open deals" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {invoices.length === 0 ? (
            <EmptyState title="No invoices recorded" hint="Record invoices for won deals / clients." />
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[720px]">
                <thead>
                  <tr>
                    <th className="th">Invoice</th><th className="th">Amount</th><th className="th">Due</th>
                    <th className="th">Status</th><th className="th">Paid</th><th className="th"></th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((i) => (
                    <tr key={i.id} className="border-t border-slate-100">
                      <td className="td">
                        <div className="font-semibold text-navy">{i.invoice_number}</div>
                        <div className="text-xs text-slate-400">{i.client_name}{i.is_recurring_retainer ? ' · retainer' : ''}</div>
                      </td>
                      <td className="td font-semibold">{money(i.amount, i.currency)}</td>
                      <td className="td text-xs">
                        {fmtDate(i.due_date, ws.timezone)}
                        {i.due_date && i.due_date < today && i.status !== 'paid' && (
                          <div className="text-rose-500">{relDays(i.due_date)}</div>
                        )}
                      </td>
                      <td className="td">
                        <StatusBadge status={i.status} />
                        <div className="mt-1">
                          <PatchSelect
                            endpoint={`/api/invoices/${i.id}`}
                            field="status"
                            value={i.status}
                            label="Invoice status"
                            options={[
                              { value: 'unpaid', label: 'Unpaid' },
                              { value: 'paid', label: 'Paid' },
                              { value: 'overdue', label: 'Overdue' },
                              { value: 'cancelled', label: 'Cancelled' },
                            ]}
                          />
                        </div>
                      </td>
                      <td className="td text-xs">{fmtDate(i.paid_at, ws.timezone)}{i.payment_reference ? ` · ${i.payment_reference}` : ''}</td>
                      <td className="td text-right">
                        <DeleteButton endpoint={`/api/invoices/${i.id}`} confirmText={`Delete ${i.invoice_number}?`} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <Card title="Record invoice">
          <QuickForm
            endpoint="/api/invoices"
            className="space-y-3"
            fields={[
              { name: 'client_id', label: 'Client', type: 'select', required: true, options: clients.map((c) => ({ value: c.id, label: c.name })) },
              { name: 'amount', label: 'Amount', type: 'number', required: true },
              { name: 'currency', label: 'Currency', type: 'select', options: [{ value: 'GBP', label: 'GBP' }, { value: 'USD', label: 'USD' }], defaultValue: ws.currency_default },
              { name: 'issue_date', label: 'Issue date', type: 'date' },
              { name: 'due_date', label: 'Due date', type: 'date', required: true },
              { name: 'is_recurring_retainer', label: 'Type', type: 'select', options: [
                { value: '0', label: 'One-time invoice' },
                { value: '1', label: 'Recurring retainer invoice' },
              ] },
              { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            submitLabel="Record invoice"
            successMessage="Invoice recorded"
          />
          <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-500">
            Mark invoices <strong>Paid</strong> from the table to record cash collected. The automation
            sweep flags unpaid invoices as overdue when the due date passes and notifies the account owner.
          </div>
        </Card>
      </div>
    </div>
  );
}
