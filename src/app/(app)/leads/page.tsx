import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all, get } from '@/lib/db';
import { fmtDate, pretty } from '@/lib/format';
import { Badge, EmptyState, PageHeader, StatusBadge } from '@/components/ui';
import { LeadTableActions } from '@/components/client/lead-actions';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 12;

export default async function LeadsPage({ searchParams }: {
  searchParams: { q?: string; status?: string; industry?: string; owner?: string; source?: string; country?: string; page?: string; mine?: string };
}) {
  const ctx = getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const where: string[] = ['l.workspace_id = ?', 'l.archived = 0'];
  const params: unknown[] = [ws.id];
  if (searchParams.q) {
    where.push('(l.company_name LIKE ? OR l.website LIKE ? OR l.notes LIKE ? OR EXISTS (SELECT 1 FROM contacts c WHERE c.lead_id = l.id AND (c.name LIKE ? OR c.business_email LIKE ?)))');
    const q = `%${searchParams.q}%`;
    params.push(q, q, q, q, q);
  }
  if (searchParams.status) { where.push('l.status = ?'); params.push(searchParams.status); }
  if (searchParams.industry) { where.push('l.industry = ?'); params.push(searchParams.industry); }
  if (searchParams.owner) { where.push('l.owner_id = ?'); params.push(searchParams.owner); }
  if (searchParams.source) { where.push('l.source = ?'); params.push(searchParams.source); }
  if (searchParams.country) { where.push('l.country = ?'); params.push(searchParams.country); }
  if (searchParams.mine === '1') { where.push('l.owner_id = ?'); params.push(ctx.user.id); }

  const whereSql = where.join(' AND ');
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n FROM leads l WHERE ${whereSql}`, ...params)?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number(searchParams.page || 1)), pages);

  const leads = all<{
    id: string; company_name: string; website: string | null; industry: string | null; country: string | null;
    status: string; source: string; score: number; owner_name: string | null; owner_id: string | null;
    created_at: string; tags: string;
  }>(
    `SELECT l.*, u.name AS owner_name FROM leads l LEFT JOIN users u ON u.id = l.owner_id
     WHERE ${whereSql} ORDER BY l.updated_at DESC LIMIT ? OFFSET ?`,
    ...params, PAGE_SIZE, (page - 1) * PAGE_SIZE,
  );

  const owners = all<{ id: string; name: string }>(
    `SELECT u.id, u.name FROM users u JOIN memberships m ON m.user_id = u.id
     WHERE m.workspace_id = ? AND m.status = 'active'`, ws.id);
  const industries = all<{ industry: string }>(
    'SELECT DISTINCT industry FROM leads WHERE workspace_id = ? AND industry IS NOT NULL ORDER BY industry', ws.id);

  const baseQ = (over: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, ...over })) if (v) sp.set(k, v);
    return `?${sp.toString()}`;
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
        <input className="input col-span-2" name="q" placeholder="Search company, contact, email…" defaultValue={searchParams.q || ''} />
        <select className="input" name="status" defaultValue={searchParams.status || ''}>
          <option value="">All statuses</option>
          {['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].map((s) => (
            <option key={s} value={s}>{pretty(s)}</option>
          ))}
        </select>
        <select className="input" name="owner" defaultValue={searchParams.owner || ''}>
          <option value="">All owners</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <select className="input" name="source" defaultValue={searchParams.source || ''}>
          <option value="">All sources</option>
          {['manual', 'csv_import', 'website_form', 'referral', 'linkedin', 'ads'].map((s) => (
            <option key={s} value={s}>{pretty(s)}</option>
          ))}
        </select>
        <select className="input" name="industry" defaultValue={searchParams.industry || ''}>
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
