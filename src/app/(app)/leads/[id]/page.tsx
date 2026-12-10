import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all, get } from '@/lib/db';
import type { Contact, Deal, Lead, Task } from '@/lib/types';
import { fmtDate, fmtDateTime, money, pretty } from '@/lib/format';
import { Badge, Card, PageHeader, StatusBadge } from '@/components/ui';
import {
  AddContactForm, AuditPanel, CreateDealForm, LeadStatusControl, QuickTaskForm, DeleteLeadButton,
} from '@/components/client/lead-detail-actions';

export const dynamic = 'force-dynamic';

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const lead = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', id, ws.id);
  if (!lead) notFound();

  const contacts = all<Contact>('SELECT * FROM contacts WHERE lead_id = ? AND workspace_id = ? ORDER BY created_at', lead.id, ws.id);
  const activities = all<{ summary: string; type: string; channel: string | null; outcome: string | null; timestamp: string; user_name: string | null }>(
    `SELECT a.*, u.name AS user_name FROM activities a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.lead_id = ? AND a.workspace_id = ? ORDER BY a.timestamp DESC LIMIT 30`, lead.id, ws.id);
  const deals = all<Deal & { owner_name: string | null }>(
    `SELECT d.*, u.name AS owner_name FROM deals d LEFT JOIN users u ON u.id = d.owner_id
     WHERE d.lead_id = ? AND d.workspace_id = ? ORDER BY d.created_at DESC`, lead.id, ws.id);
  const tasks = all<Task>('SELECT * FROM tasks WHERE lead_id = ? AND workspace_id = ? ORDER BY due_at', lead.id, ws.id);
  const audits = all<{ id: string; website_url: string; status: string; ai_model: string; created_at: string; observations_json: string; recommendations_json: string; outreach_angle: string | null }>(
    'SELECT * FROM audits WHERE lead_id = ? AND workspace_id = ? ORDER BY created_at DESC', lead.id, ws.id);
  const outreach = all<{ id: string; subject: string; channel: string; approval_status: string; sent_at: string | null; reply_status: string; do_not_contact_blocked: number }>(
    'SELECT * FROM outreach_messages WHERE lead_id = ? AND workspace_id = ? ORDER BY created_at DESC', lead.id, ws.id);
  const meetings = all<{ id: string; title: string; start_at: string; booking_status: string }>(
    'SELECT * FROM meetings WHERE lead_id = ? AND workspace_id = ? ORDER BY start_at', lead.id, ws.id);
  const owner = lead.owner_id ? get<{ name: string }>('SELECT name FROM users WHERE id = ?', lead.owner_id) : null;

  return (
    <div>
      <PageHeader
        title={lead.company_name}
        subtitle={`${pretty(lead.status)} · score ${lead.score}/100 · owner ${owner?.name ?? 'unassigned'} · source ${pretty(lead.source)}`}
        actions={
          <>
            <Link href={`/outreach?lead=${lead.id}`} className="btn-secondary">New outreach</Link>
            <DeleteLeadButton leadId={lead.id} companyName={lead.company_name} />
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <LeadStatusControl leadId={lead.id} status={lead.status} />
        {lead.tags.split(',').filter(Boolean).map((t) => <Badge key={t} tone="blue">{t}</Badge>)}
        {lead.company_type && lead.company_type !== 'unknown' && (
          <Badge tone="navy">{pretty(lead.company_type)}</Badge>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Company information">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <div><dt className="text-xs font-semibold uppercase text-slate-400">Website</dt>
                <dd>{lead.website ? <a className="text-brand hover:underline" href={lead.website} target="_blank" rel="noreferrer">{lead.website}</a> : '—'}</dd></div>
              <div><dt className="text-xs font-semibold uppercase text-slate-400">Industry</dt><dd>{lead.industry ?? '—'}</dd></div>
              <div><dt className="text-xs font-semibold uppercase text-slate-400">Country</dt><dd>{lead.country ?? '—'}</dd></div>
              <div><dt className="text-xs font-semibold uppercase text-slate-400">Created</dt><dd>{fmtDate(lead.created_at, ws.timezone)}</dd></div>
              <div className="col-span-2"><dt className="text-xs font-semibold uppercase text-slate-400">Notes</dt><dd className="whitespace-pre-wrap">{lead.notes ?? '—'}</dd></div>
            </dl>
          </Card>

          <Card title={`Contacts (${contacts.length})`}>
            <div className="space-y-3">
              {contacts.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2">
                  <div>
                    <div className="text-sm font-semibold text-navy">
                      {c.name} {c.do_not_contact ? <Badge tone="rose">Do not contact</Badge> : null}
                    </div>
                    <div className="text-xs text-slate-400">{c.job_title ?? '—'} · {c.business_email ?? 'no email'} · {c.phone ?? 'no phone'}</div>
                    <div className="text-[11px] text-slate-400">
                      Source: {c.data_source ?? '—'}
                      {c.lawful_basis_notes ? ` · Lawful basis: ${c.lawful_basis_notes}` : ''}
                    </div>
                  </div>
                </div>
              ))}
              {contacts.length === 0 && <p className="text-sm text-slate-400">No contacts yet.</p>}
              <AddContactForm leadId={lead.id} />
            </div>
          </Card>

          <Card title="AI Research & Audit">
            <AuditPanel leadId={lead.id} website={lead.website} companyName={lead.company_name} audits={audits} />
          </Card>

          <Card title="Deals">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Deal</th><th className="th">Stage</th><th className="th">Value</th><th className="th">Close date</th>
                </tr>
              </thead>
              <tbody>
                {deals.map((d) => (
                  <tr key={d.id} className="border-t border-slate-100">
                    <td className="td font-semibold text-navy">{d.title}<div className="text-xs text-slate-400">{d.service} · {d.owner_name}</div></td>
                    <td className="td"><StatusBadge status={d.stage.toLowerCase().replace(' ', '_')} /></td>
                    <td className="td font-semibold">{money(d.amount, d.currency)}</td>
                    <td className="td text-xs">{fmtDate(d.expected_close_date, ws.timezone)}</td>
                  </tr>
                ))}
                {deals.length === 0 && <tr><td className="td text-slate-400">No deals yet.</td></tr>}
              </tbody>
            </table>
            <div className="mt-3"><CreateDealForm leadId={lead.id} currency={ws.currency_default} /></div>
          </Card>

          <Card title="Timeline / Activities">
            <ul className="space-y-3">
              {activities.map((a, i) => (
                <li key={i} className="flex items-start gap-3">
                  <span className="badge bg-slate-100 text-slate-600">{a.type}</span>
                  <div>
                    <div className="text-sm text-slate-700">{a.summary}</div>
                    <div className="text-xs text-slate-400">
                      {a.user_name ? `${a.user_name} · ` : ''}{fmtDateTime(a.timestamp, ws.timezone)}
                      {a.channel ? ` · ${a.channel}` : ''}{a.outcome ? ` · ${a.outcome}` : ''}
                    </div>
                  </div>
                </li>
              ))}
              {activities.length === 0 && <li className="text-sm text-slate-400">No activity yet.</li>}
            </ul>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Follow-up tasks">
            <ul className="space-y-2">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-navy">{t.title}</div>
                    <div className="text-xs text-slate-400">due {fmtDate(t.due_at, ws.timezone)} · {t.priority}</div>
                  </div>
                  <StatusBadge status={t.status} />
                </li>
              ))}
              {tasks.length === 0 && <li className="text-sm text-slate-400">No tasks.</li>}
            </ul>
            <div className="mt-3"><QuickTaskForm leadId={lead.id} /></div>
          </Card>

          <Card title="Meetings">
            <ul className="space-y-2">
              {meetings.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-navy">{m.title}</div>
                    <div className="text-xs text-slate-400">{fmtDateTime(m.start_at, ws.timezone)}</div>
                  </div>
                  <StatusBadge status={m.booking_status} />
                </li>
              ))}
              {meetings.length === 0 && <li className="text-sm text-slate-400">No meetings.</li>}
            </ul>
          </Card>

          <Card title="Outreach">
            <ul className="space-y-2">
              {outreach.map((o) => (
                <li key={o.id} className="rounded-lg border border-slate-100 px-3 py-2">
                  <div className="text-sm font-medium text-navy">{o.subject || '(no subject)'}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <StatusBadge status={o.approval_status} />
                    <Badge>{o.channel}</Badge>
                    {o.sent_at && <Badge tone="green">sent {fmtDate(o.sent_at, ws.timezone)}</Badge>}
                    {o.do_not_contact_blocked ? <Badge tone="rose">DNC blocked</Badge> : null}
                  </div>
                </li>
              ))}
              {outreach.length === 0 && <li className="text-sm text-slate-400">No outreach yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
