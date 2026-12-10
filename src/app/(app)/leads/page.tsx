import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { listActiveMembers, listLeadIndustries, listLeads } from '@/lib/data';
import { fmtDate, pretty } from '@/lib/format';
import { Badge, EmptyState, PageHeader, StatusBadge } from '@/components/ui';
import { LeadTableActions } from '@/components/client/lead-actions';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 12;

export default async function LeadsPage({ searchParams }: {
  searchParams: Promise<{ q?: string; status?: string; industry?: string; owner?: string; source?: string; country?: string; page?: string; mine?: string }>;
}) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;
  const sp = await searchParams;

  const filters = {
    q: sp.q, status: sp.status, industry: sp.industry, source: sp.source, country: sp.country,
    owner: sp.mine === '1' ? ctx.user.id : sp.owner,
  };
  const page = Math.max(1, Number(sp.page || 1));
  const { leads, total } = await listLeads(ws.id, { ...filters, page, perPage: PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const owners = await listActiveMembers(ws.id);
  const industries = (await listLeadIndustries(ws.id)).map((industry) => ({ industry }));

  const baseQ = (over: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...over })) if (v) qs.set(k, String(v));
    return `?${qs.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title="Leads / Contacts"
        subtitle={`${total} leads in ${ws.agency_name} · duplicates auto-detected by domain & email`}
        actions={
          <>
            <Link href="/leads/import" className="btn-secondary">Import CSV</Link>
            <Link href="/leads/new" className="btn-primary">+ New lead</Link>
            <a href="/api/export/leads" className="btn-secondary">Export</a>
          </>
        }
      />

      {/* Filters */}
      <form className="card mb-4 grid grid-cols-2 gap-2 p-3 md:grid-cols-7" method="get">
        <input className="input col-span-2" name="q" placeholder="Search company, contact, email…" defaultValue={sp.q || ''} />
        <select className="input" name="status" defaultValue={sp.status || ''}>
          <option value="">All statuses</option>
          {['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].map((s) => (
            <option key={s} value={s}>{pretty(s)}</option>
          ))}
        </select>
        <select className="input" name="owner" defaultValue={sp.owner || ''}>
          <option value="">All owners</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <select className="input" name="source" defaultValue={sp.source || ''}>
          <option value="">All sources</option>
          {['manual', 'csv_import', 'website_form', 'referral', 'linkedin', 'ads'].map((s) => (
            <option key={s} value={s}>{pretty(s)}</option>
          ))}
        </select>
        <select className="input" name="industry" defaultValue={sp.industry || ''}>
          <option value="">All industries</option>
          {industries.map((i) => <option key={i.industry} value={i.industry}>{i.industry}</option>)}
        </select>
        <button className="btn-primary" type="submit">Filter</button>
      </form>

      {leads.length === 0 ? (
        <EmptyState
          title="No leads match"
          hint="Try different filters, add a lead manually, or import a CSV list."
          action={<Link href="/leads/new" className="btn-primary mt-2">+ New lead</Link>}
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead>
              <tr>
                <th className="th w-8"></th>
                <th className="th">Company</th>
                <th className="th">Status</th>
                <th className="th">Score</th>
                <th className="th">Owner</th>
                <th className="th">Source</th>
                <th className="th">Tags</th>
                <th className="th">Created</th>
                <th className="th"></th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                  <td className="td"><input type="checkbox" className="lead-select rounded border-slate-300" value={l.id} aria-label={`Select ${l.company_name}`} /></td>
                  <td className="td">
                    <Link href={`/leads/${l.id}`} className="font-semibold text-navy hover:text-brand hover:underline">{l.company_name}</Link>
                    <div className="text-xs text-slate-400">{l.website || 'no website'} {l.industry ? `· ${l.industry}` : ''}</div>
                  </td>
                  <td className="td"><StatusBadge status={l.status} /></td>
                  <td className="td">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-14 rounded-full bg-slate-100">
                        <div className={`h-1.5 rounded-full ${l.score >= 60 ? 'bg-emerald-500' : l.score >= 30 ? 'bg-amber-500' : 'bg-slate-300'}`} style={{ width: `${l.score}%` }} />
                      </div>
                      <span className="text-xs font-semibold">{l.score}</span>
                    </div>
                  </td>
                  <td className="td text-xs">{l.owner_name ?? '—'}</td>
                  <td className="td"><Badge>{pretty(l.source)}</Badge></td>
                  <td className="td">
                    <div className="flex flex-wrap gap-1">
                      {l.tags.split(',').filter(Boolean).slice(0, 2).map((t) => <Badge key={t} tone="blue">{t}</Badge>)}
                    </div>
                  </td>
                  <td className="td text-xs text-slate-400">{fmtDate(l.created_at, ws.timezone)}</td>
                  <td className="td text-right">
                    <Link href={`/leads/${l.id}`} className="text-xs font-semibold text-brand hover:underline">Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Bulk actions (client) */}
      <LeadTableActions owners={owners} />

      {/* Pagination */}
      <div className="mt-4 flex items-center justify-between text-sm">
        <span className="text-slate-400">Page {page} of {pages}</span>
        <div className="flex gap-2">
          {page > 1 && <Link className="btn-secondary" href={baseQ({ page: String(page - 1) })}>← Previous</Link>}
          {page < pages && <Link className="btn-secondary" href={baseQ({ page: String(page + 1) })}>Next →</Link>}
        </div>
      </div>
    </div>
  );
}
