import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { activityCounts, funnelCounts, revenueByMonth, sourcePerformance, teamPerformance } from '@/lib/stats';
import { money, moneySplit, monthLabel, pretty } from '@/lib/format';
import { Card, PageHeader, ProgressBar, StatCard } from '@/components/ui';
import { dashboardStats } from '@/lib/stats';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const sources = await sourcePerformance(ws.id);
  const team = await teamPerformance(ws.id);
  const funnel = await funnelCounts(ws.id);
  const revenue = await revenueByMonth(ws.id, 6);
  const activities = await activityCounts(ws.id);
  const s = await dashboardStats(ws.id);

  const maxFunnel = Math.max(1, ...funnel.map((f) => f.count));
  const byMonth: Record<string, Record<string, number>> = {};
  for (const r of revenue) {
    byMonth[r.ym] = byMonth[r.ym] || {};
    byMonth[r.ym][r.currency] = r.total;
  }

  return (
    <div>
      <PageHeader
        title="Reports"
        subtitle="Source performance, team performance, funnel conversion, revenue and activity. GBP and USD are never mixed."
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Leads tracked" value={s.totalLeads} />
        <StatCard label="Open pipeline" value={moneySplit(s.pipelineUnweighted)} tone="brand" />
        <StatCard label="Won (this month)" value={moneySplit(s.wonThisMonth)} tone="navy" />
        <StatCard label="MRR" value={moneySplit(s.mrr)} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Lead source performance">
          <table className="w-full">
            <thead>
              <tr><th className="th">Source</th><th className="th">Leads</th><th className="th">Won</th><th className="th">Lost</th><th className="th">Win rate</th></tr>
            </thead>
            <tbody>
              {sources.map((r) => (
                <tr key={r.source} className="border-t border-slate-100">
                  <td className="td font-medium text-navy">{pretty(r.source)}</td>
                  <td className="td">{r.total}</td>
                  <td className="td text-emerald-600">{r.won}</td>
                  <td className="td text-rose-500">{r.lost}</td>
                  <td className="td">{r.total ? Math.round((r.won / r.total) * 100) : 0}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Team performance">
          <table className="w-full">
            <thead>
              <tr><th className="th">Member</th><th className="th">Role</th><th className="th">Leads</th><th className="th">Open deals</th><th className="th">Won value</th></tr>
            </thead>
            <tbody>
              {team.map((t) => (
                <tr key={t.name} className="border-t border-slate-100">
                  <td className="td font-medium text-navy">{t.name}</td>
                  <td className="td text-xs">{pretty(t.role)}</td>
                  <td className="td">{t.leads}</td>
                  <td className="td">{t.open_deals}</td>
                  <td className="td font-semibold">{t.won_value ? money(t.won_value, t.currency || 'GBP') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Funnel conversion (deal stages)">
          <ul className="space-y-2.5">
            {funnel.map((f) => (
              <li key={f.stage}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-600">{f.stage}</span>
                  <span className="font-bold text-navy">{f.count}</span>
                </div>
                <ProgressBar value={f.count} max={maxFunnel} />
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Revenue (paid invoices by month)">
          <table className="w-full">
            <thead>
              <tr><th className="th">Month</th><th className="th">GBP</th><th className="th">USD</th></tr>
            </thead>
            <tbody>
              {Object.keys(byMonth).map((ym) => (
                <tr key={ym} className="border-t border-slate-100">
                  <td className="td font-medium text-navy">{monthLabel(ym)}</td>
                  <td className="td">{byMonth[ym].GBP ? money(byMonth[ym].GBP, 'GBP') : '—'}</td>
                  <td className="td">{byMonth[ym].USD ? money(byMonth[ym].USD, 'USD') : '—'}</td>
                </tr>
              ))}
              {Object.keys(byMonth).length === 0 && (
                <tr><td className="td text-slate-400" colSpan={3}>No paid invoices yet.</td></tr>
              )}
            </tbody>
          </table>
        </Card>

        <Card title="Activity volume">
          <ul className="space-y-2">
            {activities.map((a) => (
              <li key={a.type} className="flex items-center gap-3">
                <div className="w-28 text-xs font-semibold text-slate-600">{pretty(a.type)}</div>
                <div className="h-2.5 flex-1 rounded-full bg-slate-100">
                  <div className="h-2.5 rounded-full bg-navy" style={{ width: `${(a.n / Math.max(1, activities[0].n)) * 100}%` }} />
                </div>
                <div className="w-8 text-right text-xs font-bold">{a.n}</div>
              </li>
            ))}
            {activities.length === 0 && <li className="text-sm text-slate-400">No activity recorded.</li>}
          </ul>
        </Card>

        <Card title="How these numbers work">
          <ul className="list-disc space-y-1.5 pl-5 text-xs text-slate-500">
            <li><strong>Weighted pipeline</strong> = deal amount × stage probability; unweighted is the raw sum.</li>
            <li><strong>MRR</strong> only includes active clients with a recurring billing cycle — one-time website projects are excluded.</li>
            <li><strong>Win rate</strong> per source = won ÷ total leads from that source.</li>
            <li>Currency amounts are never converted live; each currency is reported separately.</li>
            <li>Exports (CSV) contain permitted fields only; lawful-basis notes stay inside the lead record.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
