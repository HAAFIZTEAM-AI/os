import {
  countUpcomingMeetings, leadsByStatus, listDealStages, listWorkspaceUsers, taskStats,
} from './data';
import { supabase } from './supabase';

/** Aggregated reads used by the dashboard, reports and finance pages.
 *  Every underlying fetch is tenant-scoped (workspace_id from the verified
 *  session); aggregation happens in JS over the scoped rows. */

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

function err(ctx: string, e: { message: string } | null): never {
  throw new Error(`stats:${ctx}: ${e?.message ?? 'unknown error'}`);
}

export async function dashboardStats(wsId: string): Promise<DashboardStats> {
  const byStatus = await leadsByStatus(wsId);
  const totalLeads = byStatus.reduce((a, b) => a + b.n, 0);

  const { data: dealRows, error: de } = await supabase()
    .from('deals').select('stage, amount, currency, probability').eq('workspace_id', wsId);
  if (de) err('deals', de);
  const pipelineUnweighted: Record<string, number> = {};
  const pipelineWeighted: Record<string, number> = {};
  let openDeals = 0;
  for (const d of dealRows ?? []) {
    if (d.stage === 'Won' || d.stage === 'Lost') continue;
    openDeals++;
    pipelineUnweighted[d.currency] = (pipelineUnweighted[d.currency] || 0) + Number(d.amount);
    pipelineWeighted[d.currency] = (pipelineWeighted[d.currency] || 0) + (Number(d.amount) * Number(d.probability)) / 100;
  }

  const today = new Date().toISOString().slice(0, 10);
  const [meetingsUpcoming, tasks] = await Promise.all([
    countUpcomingMeetings(wsId, today),
    taskStats(wsId, today),
  ]);

  const { data: invRows, error: ie } = await supabase()
    .from('invoices').select('currency, amount, due_date').eq('workspace_id', wsId).in('status', ['unpaid', 'overdue']);
  if (ie) err('invoices', ie);
  const invOut: Record<string, number> = {};
  const invOver: Record<string, number> = {};
  for (const i of invRows ?? []) {
    const bag = (i.due_date && i.due_date < today) ? invOver : invOut;
    bag[i.currency] = (bag[i.currency] || 0) + Number(i.amount);
  }

  const { data: clientRows, error: ce } = await supabase()
    .from('clients').select('currency, retainer_amount').eq('workspace_id', wsId)
    .eq('status', 'active').in('billing_cycle', ['monthly', 'quarterly', 'yearly']);
  if (ce) err('clients', ce);
  const mrr: Record<string, number> = {};
  for (const c of clientRows ?? []) {
    mrr[c.currency] = (mrr[c.currency] || 0) + Number(c.retainer_amount);
  }

  const monthStart = `${today.slice(0, 7)}-01`;
  const { data: wonRows, error: we } = await supabase()
    .from('deals').select('currency, amount').eq('workspace_id', wsId).eq('stage', 'Won').gte('updated_at', monthStart);
  if (we) err('won', we);
  const wonThisMonth: Record<string, number> = {};
  for (const d of wonRows ?? []) {
    wonThisMonth[d.currency] = (wonThisMonth[d.currency] || 0) + Number(d.amount);
  }

  return {
    leadsByStatus: byStatus, totalLeads, pipelineUnweighted, pipelineWeighted, openDeals,
    meetingsUpcoming, tasksDueToday: tasks.dueToday, tasksOverdue: tasks.overdue, tasksOpen: tasks.open,
    invoicesOutstanding: invOut, invoicesOverdue: invOver, mrr, wonThisMonth,
  };
}

export async function sourcePerformance(wsId: string): Promise<Array<{ source: string; total: number; won: number; lost: number }>> {
  const { data, error } = await supabase().from('leads').select('source, status').eq('workspace_id', wsId).eq('archived', false);
  if (error) err('sourcePerformance', error);
  const map = new Map<string, { source: string; total: number; won: number; lost: number }>();
  for (const r of data ?? []) {
    const e = map.get(r.source) ?? { source: r.source, total: 0, won: 0, lost: 0 };
    e.total += 1;
    if (r.status === 'won') e.won += 1;
    if (r.status === 'lost') e.lost += 1;
    map.set(r.source, e);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export async function teamPerformance(wsId: string): Promise<Array<{ name: string; role: string; leads: number; open_deals: number; won_value: number; currency: string | null }>> {
  const members = await listWorkspaceUsers(wsId);
  const { data: leads, error: le } = await supabase().from('leads').select('owner_id').eq('workspace_id', wsId).eq('archived', false);
  if (le) err('team.leads', le);
  const { data: deals, error: de } = await supabase().from('deals').select('owner_id, stage, amount, currency').eq('workspace_id', wsId);
  if (de) err('team.deals', de);
  return members.map((m) => {
    const ownLeads = (leads ?? []).filter((l) => l.owner_id === m.id).length;
    const ownDeals = (deals ?? []).filter((d) => d.owner_id === m.id);
    const open = ownDeals.filter((d) => d.stage !== 'Won' && d.stage !== 'Lost').length;
    const won = ownDeals.filter((d) => d.stage === 'Won');
    return {
      name: m.name, role: m.role, leads: ownLeads, open_deals: open,
      won_value: won.reduce((a, d) => a + Number(d.amount), 0),
      currency: won[0]?.currency ?? null,
    };
  }).sort((a, b) => b.won_value - a.won_value);
}

export async function funnelCounts(wsId: string): Promise<Array<{ stage: string; count: number }>> {
  const stages = await listDealStages(wsId);
  const { data: deals, error } = await supabase().from('deals').select('stage').eq('workspace_id', wsId);
  if (error) err('funnel', error);
  return stages.map((s) => ({
    stage: s.name,
    count: (deals ?? []).filter((d) => d.stage === s.name).length,
  }));
}

export async function revenueByMonth(wsId: string, months = 6): Promise<Array<{ ym: string; currency: string; total: number }>> {
  const { data, error } = await supabase()
    .from('invoices').select('currency, amount, paid_at, issue_date').eq('workspace_id', wsId).eq('status', 'paid');
  if (error) err('revenueByMonth', error);
  const map = new Map<string, { ym: string; currency: string; total: number }>();
  for (const r of data ?? []) {
    const ym = (r.paid_at ?? r.issue_date ?? '').slice(0, 7);
    const k = `${ym}|${r.currency}`;
    const e = map.get(k) ?? { ym, currency: r.currency, total: 0 };
    e.total += Number(r.amount);
    map.set(k, e);
  }
  return [...map.values()].sort((a, b) => (a.ym < b.ym ? -1 : 1)).slice(-months * 2);
}

export async function activityCounts(wsId: string): Promise<Array<{ type: string; n: number }>> {
  const { data, error } = await supabase().from('activities').select('type').eq('workspace_id', wsId);
  if (error) err('activityCounts', error);
  const map = new Map<string, number>();
  for (const r of data ?? []) map.set(r.type, (map.get(r.type) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n }));
}
