import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { dashboardStats } from '@/lib/stats';
import { moneySplit } from '@/lib/format';
import { PageHeader, StatCard } from '@/components/ui';
import { KanbanBoard } from '@/components/client/kanban';

export const dynamic = 'force-dynamic';

export default async function PipelinePage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const stages = all<{ name: string; kind: string }>(
    'SELECT name, kind FROM deal_stages WHERE workspace_id = ? ORDER BY position', ws.id);
  const deals = all<{
    id: string; title: string; company_name: string; amount: number; currency: string;
    stage: string; probability: number; expected_close_date: string | null; owner_name: string | null;
  }>(
    `SELECT d.*, l.company_name, u.name AS owner_name FROM deals d
     JOIN leads l ON l.id = d.lead_id LEFT JOIN users u ON u.id = d.owner_id
     WHERE d.workspace_id = ? ORDER BY d.amount DESC`, ws.id);
  const s = dashboardStats(ws.id);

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
