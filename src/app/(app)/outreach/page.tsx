import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { listLeadsLite, listOutreach, listTemplates } from '@/lib/data';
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

  const messages = await listOutreach(ws.id);
  const leads = await listLeadsLite(ws.id);
  const templates = (await listTemplates(ws.id)).map((t) => ({ id: t.id, name: t.name, category: t.category }));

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
