import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDateTime, pretty } from '@/lib/format';
import { Badge, Card, EmptyState, PageHeader, StatusBadge } from '@/components/ui';
import { DeleteButton, PatchButton, PatchSelect, PostButton } from '@/components/client/crud';
import { OutreachComposer } from '@/components/client/outreach-composer';

export const dynamic = 'force-dynamic';

export default async function OutreachPage({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const messages = all<{
    id: string; subject: string; channel: string; approval_status: string; sent_at: string | null;
    reply_status: string; do_not_contact_blocked: number; company_name: string; contact_name: string | null;
  }>(
    `SELECT o.*, l.company_name, c.name AS contact_name FROM outreach_messages o
     JOIN leads l ON l.id = o.lead_id LEFT JOIN contacts c ON c.id = o.contact_id
     WHERE o.workspace_id = ? ORDER BY o.created_at DESC`, ws.id);
  const leads = all<{ id: string; company_name: string }>(
    'SELECT id, company_name FROM leads WHERE workspace_id = ? AND archived = 0 ORDER BY company_name', ws.id);
  const templates = all<{ id: string; name: string; category: string }>(
    'SELECT id, name, category FROM templates WHERE workspace_id = ? ORDER BY category', ws.id);

  const pending = messages.filter((m) => ['pending_approval', 'draft'].includes(m.approval_status));
  const approved = messages.filter((m) => m.approval_status === 'approved');
  const sent = messages.filter((m) => m.approval_status === 'sent');

  function MsgList({ items, title, empty }: { items: typeof messages; title: string; empty: string }) {
    return (
      <Card title={`${title} (${items.length})`}>
        {items.length === 0 ? <EmptyState title={empty} /> : (
          <ul className="space-y-2">
            {items.map((m) => (
              <li key={m.id} className="rounded-lg border border-slate-100 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-navy">{m.subject || '(no subject)'}</div>
                    <div className="text-xs text-slate-400">
                      {m.company_name} · {m.contact_name ?? 'no contact'} · {m.channel}
                      {m.sent_at ? ` · sent ${fmtDateTime(m.sent_at, ws.timezone)}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={m.approval_status} />
                    {m.do_not_contact_blocked ? <Badge tone="rose">DNC blocked</Badge> : null}
                    {m.approval_status === 'pending_approval' && (
                      <PatchButton endpoint={`/api/outreach/${m.id}`} body={{ approval_status: 'approved' }} label="Approve" className="btn-primary py-1 text-xs" />
                    )}
                    {m.approval_status === 'approved' && (
                      <PostButton endpoint={`/api/outreach/${m.id}/send`} label="Mark sent" className="btn-primary py-1 text-xs" />
                    )}
                    {m.approval_status === 'sent' && (
                      <PatchSelect
                        endpoint={`/api/outreach/${m.id}`}
                        field="reply_status"
                        value={m.reply_status}
                        label="Reply status"
                        options={[
                          { value: 'none', label: 'No reply yet' },
                          { value: 'replied', label: 'Replied' },
                          { value: 'meeting_booked', label: 'Meeting booked' },
                          { value: 'no_reply', label: 'No response' },
                          { value: 'bounced', label: 'Bounced' },
                        ]}
                      />
                    )}
                    <DeleteButton endpoint={`/api/outreach/${m.id}`} confirmText="Delete message?" />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        title="Outreach Center"
        subtitle="AI drafts → salesperson review → approve → send manually (provider sync is Phase 2). Reply tracking is manual in the MVP."
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <Card title="New outreach draft">
            <OutreachComposer leads={leads} templates={templates} preselectedLead={sp.lead} />
          </Card>
          <MsgList items={pending} title="Awaiting approval" empty="Inbox zero — nothing to review" />
        </div>
        <div className="space-y-5">
          <MsgList items={approved} title="Approved, ready to send" empty="Nothing approved yet" />
          <MsgList items={sent} title="Sent log" empty="Nothing sent yet" />
        </div>
      </div>
    </div>
  );
}
