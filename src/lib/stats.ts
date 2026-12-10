import { all, get } from './db';

/** Aggregated reads used by the dashboard, reports and finance pages. */

export interface DashboardStats {
  leadsByStatus: { status: string; n: number }[];
  totalLeads: number;
  pipelineUnweighted: Record<string, number>;
  pipelineWeighted: Record<string, number>;
  openDeals: number;
  meetingsUpcoming: number;
  tasksDueToday: number;
  tasksOverdue: number;
  tasksOpen: number;
  invoicesOutstanding: Record<string, number>;
  invoicesOverdue: Record<string, number>;
  mrr: Record<string, number>;
  wonThisMonth: Record<string, number>;
}

export function dashboardStats(wsId: string): DashboardStats {
  const leadsByStatus = all<{ status: string; n: number }>(
    'SELECT status, COUNT(*) AS n FROM leads WHERE workspace_id = ? AND archived = 0 GROUP BY status', wsId);

  const deals = all<{ stage: string; amount: number; currency: string; probability: number }>(
    'SELECT stage, amount, currency, probability FROM deals WHERE workspace_id = ?', wsId);
  const pipelineUnweighted: Record<string, number> = {};
  const pipelineWeighted: Record<string, number> = {};
  let openDeals = 0;
  for (const d of deals) {
    if (d.stage === 'Won' || d.stage === 'Lost') continue;
    openDeals++;
    pipelineUnweighted[d.currency] = (pipelineUnweighted[d.currency] || 0) + d.amount;
    pipelineWeighted[d.currency] = (pipelineWeighted[d.currency] || 0) + (d.amount * d.probability) / 100;
  }

  const today = new Date().toISOString().slice(0, 10);
  const meetingsUpcoming = get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM meetings WHERE workspace_id = ? AND start_at >= ? AND booking_status IN ('scheduled','confirmed')",
    wsId, today)?.n ?? 0;
  const tasksDueToday = get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ? AND status = 'open' AND due_at IS NOT NULL AND substr(due_at,1,10) = ?", wsId, today)?.n ?? 0;
  const tasksOverdue = get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ? AND status = 'open' AND due_at IS NOT NULL AND substr(due_at,1,10) < ?", wsId, today)?.n ?? 0;
  const tasksOpen = get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ? AND status = 'open'", wsId)?.n ?? 0;

  const invOut: Record<string, number> = {};
  const invOver: Record<string, number> = {};
  for (const i of all<{ currency: string; amount: number; overdue: number }>(
    `SELECT currency, amount, due_date < ? AS overdue FROM invoices
     WHERE workspace_id = ? AND status IN ('unpaid','overdue')`, today, wsId)) {
    const bag = i.overdue ? invOver : invOut;
    bag[i.currency] = (bag[i.currency] || 0) + i.amount;
  }

  const mrr: Record<string, number> = {};
  for (const c of all<{ currency: string; retainer_amount: number }>(
    `SELECT currency, retainer_amount FROM clients
     WHERE workspace_id = ? AND status = 'active' AND billing_cycle IN ('monthly','quarterly','yearly')`, wsId)) {
    mrr[c.currency] = (mrr[c.currency] || 0) + c.retainer_amount;
  }

  const monthStart = `${today.slice(0, 7)}-01`;
  const wonThisMonth: Record<string, number> = {};
  for (const d of all<{ currency: string; amount: number }>(
    "SELECT currency, amount FROM deals WHERE workspace_id = ? AND stage = 'Won' AND updated_at >= ?", wsId, monthStart)) {
    wonThisMonth[d.currency] = (wonThisMonth[d.currency] || 0) + d.amount;
  }

  const totalLeads = get<{ n: number }>(
    'SELECT COUNT(*) AS n FROM leads WHERE workspace_id = ? AND archived = 0', wsId)?.n ?? 0;

  return {
    leadsByStatus, totalLeads, pipelineUnweighted, pipelineWeighted, openDeals,
    meetingsUpcoming, tasksDueToday, tasksOverdue, tasksOpen,
    invoicesOutstanding: invOut, invoicesOverdue: invOver, mrr, wonThisMonth,
  };
}

export function sourcePerformance(wsId: string) {
  return all<{ source: string; total: number; won: number; lost: number }>(
    `SELECT source, COUNT(*) AS total,
       SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END) AS won,
       SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) AS lost
     FROM leads WHERE workspace_id = ? AND archived = 0 GROUP BY source ORDER BY total DESC`, wsId);
}

export function teamPerformance(wsId: string) {
  return all<{ name: string; role: string; leads: number; open_deals: number; won_value: number; currency: string | null }>(
    `SELECT u.name, m.role,
       (SELECT COUNT(*) FROM leads l WHERE l.owner_id = u.id AND l.workspace_id = m.workspace_id AND l.archived = 0) AS leads,
       (SELECT COUNT(*) FROM deals d WHERE d.owner_id = u.id AND d.workspace_id = m.workspace_id AND d.stage NOT IN ('Won','Lost')) AS open_deals,
       (SELECT COALESCE(SUM(d.amount),0) FROM deals d WHERE d.owner_id = u.id AND d.workspace_id = m.workspace_id AND d.stage = 'Won') AS won_value,
       (SELECT d.currency FROM deals d WHERE d.owner_id = u.id AND d.workspace_id = m.workspace_id AND d.stage = 'Won' LIMIT 1) AS currency
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.workspace_id = ? AND m.status = 'active' ORDER BY won_value DESC`, wsId);
}

export function funnelCounts(wsId: string) {
  const stages = all<{ name: string; position: number }>(
    'SELECT name, position FROM deal_stages WHERE workspace_id = ? ORDER BY position', wsId);
  return stages.map((s) => ({
    stage: s.name,
    count: get<{ n: number }>('SELECT COUNT(*) AS n FROM deals WHERE workspace_id = ? AND stage = ?', wsId, s.name)?.n ?? 0,
  }));
}

export function revenueByMonth(wsId: string, months = 6) {
  const rows = all<{ ym: string; currency: string; total: number }>(
    `SELECT substr(COALESCE(paid_at, issue_date),1,7) AS ym, currency, SUM(amount) AS total
     FROM invoices WHERE workspace_id = ? AND status = 'paid'
     GROUP BY ym, currency ORDER BY ym DESC LIMIT ?`, wsId, months * 2);
  return rows.reverse();
}

export function activityCounts(wsId: string) {
  return all<{ type: string; n: number }>(
    'SELECT type, COUNT(*) AS n FROM activities WHERE workspace_id = ? GROUP BY type ORDER BY n DESC', wsId);
}
