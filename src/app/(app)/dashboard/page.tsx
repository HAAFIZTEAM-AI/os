import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { sweepDue } from '@/lib/automation';
import { dashboardStats } from '@/lib/stats';
import {
  countActiveAutomationRules, dashboardRevenue, dealsByStage, listOpenDealsWithLead,
  listRecentActivities, listOpenTasksUpcoming, listUpcomingMeetings,
} from '@/lib/data';
import { fmtDate, fmtDateTime, money, moneySplit, pretty, relDays } from '@/lib/format';
import { Card, EmptyState, PageHeader, StatCard, StatusBadge } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  // Time-based automation sweep is safe & idempotent; run it on dashboard load (MVP "cron").
  await sweepDue(ws.id);

  const s = await dashboardStats(ws.id);
  const tz = ws.timezone;
  const upcoming = await listUpcomingMeetings(ws.id);
  const tasks = await listOpenTasksUpcoming(ws.id);
  const recent = await listRecentActivities(ws.id);
  const topDeals = await listOpenDealsWithLead(ws.id);

  return (
    <div>
      <PageHeader
        title={`Welcome back, ${ctx.user.name.split(' ')[0]}`}
        subtitle={`${ws.agency_name} workspace · ${pretty(ws.timezone)} · currencies are tracked separately (GBP / USD)`}
        actions={
          <>
            <Link href="/leads/new" className="btn-primary">+ New lead</Link>
            <Link href="/pipeline" className="btn-secondary">Pipeline</Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Leads" value={s.totalLeads} sub={s.leadsByStatus.map((l) => `${pretty(l.status)} ${l.n}`).join(' · ') || 'none yet'} />
        <StatCard label="Open pipeline" value={moneySplit(s.pipelineUnweighted)} tone="brand" sub={`weighted: ${moneySplit(s.pipelineWeighted)} · ${s.openDeals} deals`} />
        <StatCard label="Won this month" value={moneySplit(s.wonThisMonth)} tone="navy" sub="closed-won deal value" />
        <StatCard label="Cash collected" value={<CashCollected wsId={ws.id} />} sub="paid invoices (all time)" />
        <StatCard label="Outstanding" value={moneySplit(s.invoicesOutstanding)} sub={`overdue: ${moneySplit(s.invoicesOverdue)}`} />
        <StatCard label="MRR" value={moneySplit(s.mrr)} sub="active recurring retainers only" />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Tasks open" value={s.tasksOpen} sub={`${s.tasksDueToday} due today · ${s.tasksOverdue} overdue`} />
        <StatCard label="Meetings" value={s.meetingsUpcoming} sub="scheduled / confirmed upcoming" />
        <StatCard label="Leads won" value={s.leadsByStatus.find((l) => l.status === 'won')?.n ?? 0} sub="lifetime" />
        <StatCard label="Automation" value={await countActiveAutomationRules(ws.id)} sub="active rules" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card title="Funnel (deals per stage)">
          <Funnel wsId={ws.id} />
        </Card>

        <Card title="Upcoming meetings" actions={<Link className="text-xs font-semibold text-brand hover:underline" href="/meetings">View all</Link>}>
          {upcoming.length === 0 ? (
            <EmptyState title="No upcoming meetings" hint="Booked meetings will show up here." />
          ) : (
            <ul className="space-y-3">
              {upcoming.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-navy">{m.title}</div>
                    <div className="text-xs text-slate-400">{m.company_name} · {fmtDateTime(m.start_at, tz)} ({relDays(m.start_at)})</div>
                  </div>
                  <StatusBadge status={m.booking_status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="My follow-ups" actions={<Link className="text-xs font-semibold text-brand hover:underline" href="/tasks">View all</Link>}>
          {tasks.length === 0 ? (
            <EmptyState title="Inbox zero" hint="No open tasks — great work!" />
          ) : (
            <ul className="space-y-3">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-navy">{t.title}</div>
                    <div className="text-xs text-slate-400">{t.company_name ?? 'General'} · due {fmtDate(t.due_at, tz)} ({relDays(t.due_at)})</div>
                  </div>
                  <span className={`badge ${t.priority === 'high' ? 'bg-rose-100 text-rose-700' : t.priority === 'medium' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>
                    {t.priority}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Top open deals" actions={<Link className="text-xs font-semibold text-brand hover:underline" href="/pipeline">Open pipeline</Link>}>
          <table className="w-full">
            <tbody>
              {topDeals.map((d) => (
                <tr key={d.id} className="border-b border-slate-50 last:border-0">
                  <td className="td">
                    <div className="font-semibold text-navy">{d.title}</div>
                    <div className="text-xs text-slate-400">{d.company_name}</div>
                  </td>
                  <td className="td text-right font-semibold">{money(d.amount, d.currency)}</td>
                  <td className="td text-right"><StatusBadge status={d.stage.toLowerCase().replace(' ', '_')} /></td>
                </tr>
              ))}
              {topDeals.length === 0 && <tr><td className="td text-slate-400">No open deals yet.</td></tr>}
            </tbody>
          </table>
        </Card>

        <Card title="Recent activity">
          <ul className="space-y-3">
            {recent.map((a, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="mt-0.5 badge bg-slate-100 text-slate-600">{a.type}</span>
                <div>
                  <div className="text-sm text-slate-700">{a.summary}</div>
                  <div className="text-xs text-slate-400">{a.company_name ? `${a.company_name} · ` : ''}{fmtDateTime(a.timestamp, tz)}</div>
                </div>
              </li>
            ))}
            {recent.length === 0 && <li className="text-sm text-slate-400">No activity yet.</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}

async function CashCollected({ wsId }: { wsId: string }) {
  const rows = await dashboardRevenue(wsId);
  const by: Record<string, number> = {};
  rows.forEach((r) => { by[r.currency] = r.total; });
  return <>{moneySplit(by)}</>;
}

async function Funnel({ wsId }: { wsId: string }) {
  const rows = await dealsByStage(wsId);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.stage} className="flex items-center gap-3">
          <div className="w-32 truncate text-xs font-medium text-slate-600">{r.stage}</div>
          <div className="h-2.5 flex-1 rounded-full bg-slate-100">
            <div className="h-2.5 rounded-full bg-brand" style={{ width: `${(r.n / max) * 100}%` }} />
          </div>
          <div className="w-6 text-right text-xs font-bold text-navy">{r.n}</div>
        </li>
      ))}
      {rows.length === 0 && <li className="text-sm text-slate-400">No deals yet — create one from a lead page.</li>}
    </ul>
  );
}
