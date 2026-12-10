import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { listDeals, listDealStages } from '@/lib/data';
import { dashboardStats } from '@/lib/stats';
import { moneySplit } from '@/lib/format';
import { PageHeader, StatCard } from '@/components/ui';
import { KanbanBoard } from '@/components/client/kanban';

export const dynamic = 'force-dynamic';

export default async function PipelinePage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const stages = (await listDealStages(ws.id)).map((st) => ({ name: st.name, kind: st.kind }));
  const deals = (await listDeals(ws.id))
    .map((d) => ({
      id: d.id, title: d.title, company_name: d.company_name ?? '', amount: d.amount, currency: d.currency,
      stage: d.stage, probability: d.probability, expected_close_date: d.expected_close_date, owner_name: d.owner_name,
    }))
    .sort((a, b) => b.amount - a.amount);
  const s = await dashboardStats(ws.id);

  return (
    <div>
      <PageHeader
        title="Sales Pipeline"
        subtitle="Default stages: New Prospect → Qualified → Audit Prepared → Contacted → Interested → Meeting Booked → Proposal Sent → Negotiation → Won / Lost"
      />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Open deals" value={s.openDeals} />
        <StatCard label="Pipeline value (unweighted)" value={moneySplit(s.pipelineUnweighted)} tone="brand" />
        <StatCard label="Pipeline value (weighted)" value={moneySplit(s.pipelineWeighted)} tone="navy" sub="amount × stage probability" />
        <StatCard label="Won this month" value={moneySplit(s.wonThisMonth)} />
      </div>
      <div className="card p-4">
        <KanbanBoard stages={stages} deals={deals} timezone={ws.timezone} />
      </div>
    </div>
  );
}
