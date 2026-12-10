import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { Badge, EmptyState, PageHeader } from '@/components/ui';
import { PatchButton } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function ContactsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const contacts = all<{
    id: string; name: string; job_title: string | null; business_email: string | null; phone: string | null;
    linkedin_url: string | null; do_not_contact: number; data_source: string | null; lawful_basis_notes: string | null;
    company_name: string; lead_id: string;
  }>(
    `SELECT c.*, l.company_name FROM contacts c JOIN leads l ON l.id = c.lead_id
     WHERE c.workspace_id = ? ORDER BY c.do_not_contact, c.created_at DESC`, ws.id);

  return (
    <div>
      <PageHeader
        title="Contacts"
        subtitle="One company can have multiple contacts. Data source and lawful-basis notes are recorded for UK outreach compliance."
      />
      {contacts.length === 0 ? (
        <EmptyState title="No contacts yet" hint="Add contacts from a lead detail page." action={<Link className="btn-primary mt-2" href="/leads">Go to leads</Link>} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead>
              <tr>
                <th className="th">Name</th><th className="th">Company</th><th className="th">Email / Phone</th>
                <th className="th">Compliance</th><th className="th">Do not contact</th>
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id} className={`border-t border-slate-100 ${c.do_not_contact ? 'bg-rose-50/40' : ''}`}>
                  <td className="td">
                    <div className="font-semibold text-navy">{c.name}</div>
                    <div className="text-xs text-slate-400">{c.job_title ?? '—'}</div>
                  </td>
                  <td className="td">
                    <Link className="text-brand hover:underline" href={`/leads/${c.lead_id}`}>{c.company_name}</Link>
                  </td>
                  <td className="td text-xs">
                    {c.business_email ?? '—'}<br />{c.phone ?? ''}
                  </td>
                  <td className="td text-[11px] text-slate-500">
                    Source: {c.data_source ?? '—'}
                    {c.lawful_basis_notes ? <><br />{c.lawful_basis_notes}</> : null}
                  </td>
                  <td className="td">
                    {c.do_not_contact ? (
                      <div className="flex items-center gap-2">
                        <Badge tone="rose">Suppressed</Badge>
                        <PatchButton endpoint={`/api/contacts/${c.id}`} body={{ do_not_contact: 0 }} label="Allow" className="btn-secondary py-1 text-xs" />
                      </div>
                    ) : (
                      <PatchButton endpoint={`/api/contacts/${c.id}`} body={{ do_not_contact: 1 }} label="Add to DNC" className="btn-secondary py-1 text-xs" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
