/**
 * Typed data layer on supabase-js (service-role client).
 *
 * RULES (enforced by review + tests):
 * - Every tenant-scoped function takes wsId as its FIRST argument and applies
 *   .eq('workspace_id', wsId) to EVERY read and write. wsId always comes from
 *   the verified session (getSessionContext), never from request body/query.
 * - Joins from the old SQLite schema are executed as a scoped base query plus a
 *   scoped batch fetch of display names, merged in JS (no cross-tenant leak:
 *   both sides filtered by the same wsId).
 * - Aggregates are computed in JS over tenant-scoped rows.
 */
import { redact } from './security';
import { supabase, unwrap } from './supabase';

export type Row = Record<string, unknown>;

// ---------------------------------------------------------------- helpers ---

function err(ctx: string, e: { message: string } | null): never {
  throw new Error(`data:${ctx}: ${e?.message ?? 'unknown error'}`);
}

async function rows<T>(ctx: string, q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const res = await q;
  if (res.error) err(ctx, res.error);
  return (res.data ?? []) as T[];
}

async function row<T>(ctx: string, q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T | undefined> {
  const res = await q;
  if (res.error) err(ctx, res.error);
  const arr = (res.data ?? []) as T[];
  return arr[0];
}

/** Map of id -> display name for a set of user ids (scoped to one workspace). */
async function userNames(wsId: string, ids: string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return new Map();
  const rs = await rows<{ id: string; name: string }>(
    'userNames',
    supabase().from('users').select('id, name').in('id', uniq),
  );
  void wsId; // users are global principals; membership scoping is enforced by the caller's query
  return new Map(rs.map((r) => [r.id, r.name]));
}

async function leadNames(wsId: string, ids: string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return new Map();
  const rs = await rows<{ id: string; company_name: string }>(
    'leadNames',
    supabase().from('leads').select('id, company_name').eq('workspace_id', wsId).in('id', uniq),
  );
  return new Map(rs.map((r) => [r.id, r.company_name]));
}

export function newId(_prefix = ''): string {
  // Postgres PKs are uuid; keep the prefix arg for call-site compatibility.
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

// ------------------------------------------------------------------ users ---

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  is_super_admin: boolean;
  status: string;
  mfa_secret: string | null;
  mfa_enabled: boolean;
  reset_token_hash: string | null;
  reset_token_expires: string | null;
  created_at: string;
  updated_at: string;
}

export async function getUserByEmail(email: string): Promise<UserRow | undefined> {
  return row<UserRow>('getUserByEmail', supabase().from('users').select('*').eq('email', email.toLowerCase()).limit(1));
}

export async function getUserById(id: string): Promise<UserRow | undefined> {
  return row<UserRow>('getUserById', supabase().from('users').select('*').eq('id', id).limit(1));
}

export async function createUser(v: Partial<UserRow>): Promise<UserRow> {
  const created = await row<UserRow>('createUser', supabase().from('users').insert({ ...v }).select('*').limit(1));
  return created as UserRow;
}

export async function updateUser(id: string, v: Partial<UserRow>): Promise<void> {
  unwrap(await supabase().from('users').update(v).eq('id', id));
}

/** Workspace members with roles (users JOIN memberships). */
export async function listWorkspaceUsers(wsId: string): Promise<
  Array<{ id: string; name: string; email: string; role: string; status: string; joined_at: string }>
> {
  const ms = await rows<{ user_id: string; role: string; status: string; created_at: string }>(
    'listWorkspaceUsers.m',
    supabase().from('memberships').select('user_id, role, status, created_at').eq('workspace_id', wsId).order('created_at'),
  );
  const us = await rows<{ id: string; name: string; email: string }>(
    'listWorkspaceUsers.u',
    supabase().from('users').select('id, name, email').in('id', ms.map((m) => m.user_id)),
  );
  const byId = new Map(us.map((u) => [u.id, u]));
  return ms.map((m) => ({
    id: m.user_id,
    name: byId.get(m.user_id)?.name ?? '',
    email: byId.get(m.user_id)?.email ?? '',
    role: m.role,
    status: m.status,
    joined_at: m.created_at,
  }));
}

/** Active members of a workspace (for owner/assignee dropdowns). */
export async function listActiveMembers(wsId: string): Promise<Array<{ id: string; name: string }>> {
  const ms = await rows<{ user_id: string }>(
    'listActiveMembers',
    supabase().from('memberships').select('user_id').eq('workspace_id', wsId).eq('status', 'active'),
  );
  const us = await rows<{ id: string; name: string }>(
    'listActiveMembers.u',
    supabase().from('users').select('id, name').in('id', ms.map((m) => m.user_id)).order('name'),
  );
  return us;
}

// ------------------------------------------------------------ memberships ---

export interface Membership {
  id: string;
  user_id: string;
  workspace_id: string;
  role: string;
  invited_by: string | null;
  status: string;
  created_at: string;
}

export async function listUserWorkspaces(userId: string): Promise<
  Array<{ id: string; agency_name: string; slug: string; plan: string; status: string; role: string; timezone: string; currency_default: string }>
> {
  const ms = await rows<{ workspace_id: string; role: string }>(
    'listUserWorkspaces.m',
    supabase().from('memberships').select('workspace_id, role').eq('user_id', userId).eq('status', 'active'),
  );
  if (!ms.length) return [];
  const ws = await rows<{ id: string; agency_name: string; slug: string; plan: string; status: string; timezone: string; currency_default: string }>(
    'listUserWorkspaces.w',
    supabase().from('workspaces').select('id, agency_name, slug, plan, status, timezone, currency_default').in('id', ms.map((m) => m.workspace_id)).eq('status', 'active'),
  );
  const roleBy = new Map(ms.map((m) => [m.workspace_id, m.role]));
  return ws.map((w) => ({ ...w, role: roleBy.get(w.id) ?? 'executive' }));
}

export async function createMembership(v: Partial<Membership>): Promise<void> {
  unwrap(await supabase().from('memberships').insert(v));
}

export async function updateMembership(workspaceId: string, userId: string, v: Partial<Membership>): Promise<void> {
  unwrap(await supabase().from('memberships').update(v).eq('workspace_id', workspaceId).eq('user_id', userId));
}

export async function getMembership(wsId: string, userId: string): Promise<Membership | undefined> {
  return row<Membership>('getMembership', supabase().from('memberships').select('*').eq('workspace_id', wsId).eq('user_id', userId).limit(1));
}

// ------------------------------------------------------------- workspaces ---

export interface Workspace {
  id: string;
  agency_name: string;
  slug: string;
  plan: string;
  status: string;
  timezone: string;
  currency_default: string;
  logo_url: string | null;
  email_settings_json: string | Row;
  created_at: string;
  updated_at: string;
}

export async function getWorkspace(wsId: string): Promise<Workspace | undefined> {
  return row<Workspace>('getWorkspace', supabase().from('workspaces').select('*').eq('id', wsId).limit(1));
}

export async function firstWorkspaceId(): Promise<string | null> {
  const w = await row<{ id: string }>('firstWorkspaceId', supabase().from('workspaces').select('id').order('created_at').limit(1));
  return w?.id ?? null;
}

export async function listAllWorkspaces(): Promise<Array<Workspace & { member_count: number; lead_count: number; owner_name: string | null }>> {
  const ws = await rows<Workspace>('listAllWorkspaces', supabase().from('workspaces').select('*').order('created_at'));
  const ms = await rows<{ workspace_id: string; user_id: string; role: string }>(
    'listAllWorkspaces.m',
    supabase().from('memberships').select('workspace_id, user_id, role'),
  );
  const leads = await rows<{ workspace_id: string }>('listAllWorkspaces.l', supabase().from('leads').select('workspace_id'));
  const owners = await userNames('', ms.map((m) => m.user_id));
  return ws.map((w) => {
    const members = ms.filter((m) => m.workspace_id === w.id);
    const owner = members.find((m) => m.role === 'owner') ?? members[0];
    return {
      ...w,
      member_count: members.length,
      lead_count: leads.filter((l) => l.workspace_id === w.id).length,
      owner_name: owner ? owners.get(owner.user_id) ?? null : null,
    };
  });
}

export async function createWorkspace(v: Partial<Workspace>): Promise<string> {
  const created = await row<{ id: string }>('createWorkspace', supabase().from('workspaces').insert(v).select('id').limit(1));
  return created!.id;
}

export async function updateWorkspace(wsId: string, v: Partial<Workspace>): Promise<void> {
  unwrap(await supabase().from('workspaces').update(v).eq('id', wsId));
}

// --------------------------------------------------------------- sessions ---

export interface SessionRow {
  id: string;
  user_id: string;
  workspace_id: string | null;
  expires_at: string;
}

export async function createSessionRecord(id: string, userId: string, workspaceId: string | null, expiresAt: string): Promise<void> {
  unwrap(await supabase().from('sessions').insert({ id, user_id: userId, workspace_id: workspaceId, expires_at: expiresAt }));
}

export async function getSessionRecord(id: string): Promise<SessionRow | undefined> {
  return row<SessionRow>('getSessionRecord', supabase().from('sessions').select('id, user_id, workspace_id, expires_at').eq('id', id).limit(1));
}

export async function deleteSessionRecord(id: string): Promise<void> {
  unwrap(await supabase().from('sessions').delete().eq('id', id));
}

// ---------------------------------------------------------- login attempts ---

export async function recordLoginAttempt(email: string, ip: string): Promise<void> {
  unwrap(await supabase().from('login_attempts').insert({ email: email.toLowerCase(), ip }));
  unwrap(
    await supabase()
      .from('login_attempts')
      .delete()
      .lt('ts', new Date(Date.now() - 24 * 3600 * 1000).toISOString()),
  );
}

export async function countLoginAttempts(email: string, ip: string, since: string): Promise<number> {
  const res = await supabase()
    .from('login_attempts')
    .select('*', { count: 'exact', head: true })
    .eq('email', email.toLowerCase())
    .eq('ip', ip)
    .gt('ts', since);
  if (res.error) err('countLoginAttempts', res.error);
  return res.count ?? 0;
}

// ------------------------------------------------------------------ leads ---

export interface LeadRow {
  id: string;
  workspace_id: string;
  company_name: string;
  website: string | null;
  domain: string | null;
  industry: string | null;
  country: string | null;
  company_type: string | null;
  source: string;
  status: string;
  owner_id: string | null;
  score: number;
  notes: string | null;
  tags: string;
  budget_fit: boolean;
  decision_maker_identified: boolean;
  archived: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadFilters {
  q?: string;
  status?: string;
  industry?: string;
  source?: string;
  owner?: string;
  country?: string;
  sort?: string;
  page?: number;
  perPage?: number;
}

async function leadQuery(wsId: string, f: LeadFilters = {}): Promise<any> {
  let q = supabase().from('leads').select('*', { count: 'exact' }).eq('workspace_id', wsId).eq('archived', false);
  if (f.q) {
    const term = f.q.replace(/[%_,()]/g, ' ').trim();
    // Search company/website/notes + contact name/email within the same workspace.
    const cs = await rows<{ lead_id: string }>(
      'leadQuery.contacts',
      supabase().from('contacts').select('lead_id').eq('workspace_id', wsId)
        .or(`name.ilike.%${term}%,business_email.ilike.%${term}%`),
    );
    const ids = [...new Set(cs.map((c) => c.lead_id))];
    const parts = [`company_name.ilike.%${term}%`, `website.ilike.%${term}%`, `notes.ilike.%${term}%`];
    if (ids.length) parts.push(`id.in.(${ids.join(',')})`);
    q = q.or(parts.join(','));
  }
  if (f.status) q = q.eq('status', f.status);
  if (f.industry) q = q.eq('industry', f.industry);
  if (f.source) q = q.eq('source', f.source);
  if (f.owner) q = q.eq('owner_id', f.owner);
  if (f.country) q = q.eq('country', f.country);
  return q;
}

export async function listLeads(
  wsId: string,
  f: LeadFilters = {},
): Promise<{ leads: Array<LeadRow & { owner_name: string | null }>; total: number }> {
  const page = Math.max(1, f.page ?? 1);
  const perPage = Math.max(1, f.perPage ?? 20);
  let q = await leadQuery(wsId, f);
  const sortCol = f.sort === 'company' ? 'company_name' : f.sort === 'score' ? 'score' : 'updated_at';
  q = q.order(sortCol, { ascending: sortCol === 'company_name' }).range((page - 1) * perPage, page * perPage - 1);
  const res = await q;
  if (res.error) err('listLeads', res.error);
  const leads = (res.data ?? []) as LeadRow[];
  const owners = await userNames(wsId, leads.map((l) => l.owner_id ?? ''));
  return {
    leads: leads.map((l) => ({ ...l, owner_name: l.owner_id ? owners.get(l.owner_id) ?? null : null })),
    total: res.count ?? 0,
  };
}

export async function countLeads(wsId: string, f: LeadFilters = {}): Promise<number> {
  const res = await (await leadQuery(wsId, f)).limit(1);
  if (res.error) err('countLeads', res.error);
  return res.count ?? 0;
}

export async function getLead(wsId: string, id: string): Promise<LeadRow | undefined> {
  return row<LeadRow>('getLead', supabase().from('leads').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function listLeadsLite(wsId: string): Promise<Array<{ id: string; company_name: string }>> {
  return rows('listLeadsLite', supabase().from('leads').select('id, company_name').eq('workspace_id', wsId).order('company_name'));
}

export async function listLeadIndustries(wsId: string): Promise<string[]> {
  const rs = await rows<{ industry: string | null }>(
    'listLeadIndustries',
    supabase().from('leads').select('industry').eq('workspace_id', wsId).not('industry', 'is', null),
  );
  return [...new Set(rs.map((r) => r.industry).filter(Boolean))] as string[];
}

export async function listLeadSources(wsId: string): Promise<string[]> {
  const rs = await rows<{ source: string }>('listLeadSources', supabase().from('leads').select('source').eq('workspace_id', wsId));
  return [...new Set(rs.map((r) => r.source))];
}

export async function listLeadStatuses(wsId: string): Promise<string[]> {
  const rs = await rows<{ status: string }>('listLeadStatuses', supabase().from('leads').select('status').eq('workspace_id', wsId));
  return [...new Set(rs.map((r) => r.status))];
}

export async function createLead(wsId: string, v: Partial<LeadRow>): Promise<string> {
  const created = await row<{ id: string }>(
    'createLead',
    supabase().from('leads').insert({ ...v, workspace_id: wsId }).select('id').limit(1),
  );
  return created!.id;
}

export async function updateLead(wsId: string, id: string, v: Partial<LeadRow>): Promise<number> {
  const res = await supabase().from('leads').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateLead', res.error);
  return (res.data ?? []).length;
}

export async function leadsByStatus(wsId: string): Promise<Array<{ status: string; n: number }>> {
  const rs = await rows<{ status: string }>('leadsByStatus', supabase().from('leads').select('status').eq('workspace_id', wsId).eq('archived', false));
  const map = new Map<string, number>();
  for (const r of rs) map.set(r.status, (map.get(r.status) ?? 0) + 1);
  return [...map.entries()].map(([status, n]) => ({ status, n }));
}

export async function leadsBySource(wsId: string): Promise<Array<{ source: string; total: number; won: number; lost: number }>> {
  const rs = await rows<{ source: string; status: string }>(
    'leadsBySource',
    supabase().from('leads').select('source, status').eq('workspace_id', wsId).eq('archived', false),
  );
  const map = new Map<string, { source: string; total: number; won: number; lost: number }>();
  for (const r of rs) {
    const e = map.get(r.source) ?? { source: r.source, total: 0, won: 0, lost: 0 };
    e.total += 1;
    if (r.status === 'won') e.won += 1;
    if (r.status === 'lost') e.lost += 1;
    map.set(r.source, e);
  }
  return [...map.values()];
}

// --------------------------------------------------------------- contacts ---

export interface ContactRow {
  id: string;
  workspace_id: string;
  lead_id: string;
  name: string;
  job_title: string | null;
  business_email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  data_source: string | null;
  lawful_basis_notes: string | null;
  do_not_contact: boolean;
  created_at: string;
  updated_at: string;
}

export async function listContacts(wsId: string): Promise<Array<ContactRow & { company_name: string | null }>> {
  const cs = await rows<ContactRow>('listContacts', supabase().from('contacts').select('*').eq('workspace_id', wsId).order('do_not_contact').order('created_at', { ascending: false }));
  const leads = await leadNames(wsId, cs.map((c) => c.lead_id));
  return cs.map((c) => ({ ...c, company_name: leads.get(c.lead_id) ?? null }));
}

export async function listContactsByLead(wsId: string, leadId: string): Promise<ContactRow[]> {
  return rows('listContactsByLead', supabase().from('contacts').select('*').eq('workspace_id', wsId).eq('lead_id', leadId).order('created_at'));
}

export async function getContact(wsId: string, id: string): Promise<ContactRow | undefined> {
  return row<ContactRow>('getContact', supabase().from('contacts').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function createContact(wsId: string, v: Partial<ContactRow>): Promise<string> {
  const created = await row<{ id: string }>('createContact', supabase().from('contacts').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateContact(wsId: string, id: string, v: Partial<ContactRow>): Promise<number> {
  const res = await supabase().from('contacts').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateContact', res.error);
  return (res.data ?? []).length;
}

export async function findContactByEmail(wsId: string, email: string): Promise<ContactRow | undefined> {
  const safe = email.replace(/[%_\\]/g, '\\$&');
  return row<ContactRow>('findContactByEmail', supabase().from('contacts').select('*').eq('workspace_id', wsId).ilike('business_email', safe).limit(1));
}

export async function listContactIds(wsId: string): Promise<string[]> {
  const rs = await rows<{ id: string }>('listContactIds', supabase().from('contacts').select('id').eq('workspace_id', wsId));
  return rs.map((r) => r.id);
}

// ------------------------------------------------------------------ deals ---

export interface DealRow {
  id: string;
  workspace_id: string;
  lead_id: string;
  title: string;
  service: string | null;
  amount: number;
  currency: string;
  stage: string;
  probability: number;
  expected_close_date: string | null;
  owner_id: string | null;
  loss_reason: string | null;
  created_at: string;
  updated_at: string;
}

export async function listDeals(wsId: string): Promise<Array<DealRow & { company_name: string | null; owner_name: string | null }>> {
  const ds = await rows<DealRow>('listDeals', supabase().from('deals').select('*').eq('workspace_id', wsId).order('created_at', { ascending: false }));
  const leads = await leadNames(wsId, ds.map((d) => d.lead_id));
  const owners = await userNames(wsId, ds.map((d) => d.owner_id ?? ''));
  return ds.map((d) => ({
    ...d,
    company_name: leads.get(d.lead_id) ?? null,
    owner_name: d.owner_id ? owners.get(d.owner_id) ?? null : null,
  }));
}

export async function listDealsByLead(wsId: string, leadId: string): Promise<Array<DealRow & { owner_name: string | null }>> {
  const ds = await rows<DealRow>('listDealsByLead', supabase().from('deals').select('*').eq('workspace_id', wsId).eq('lead_id', leadId).order('created_at', { ascending: false }));
  const owners = await userNames(wsId, ds.map((d) => d.owner_id ?? ''));
  return ds.map((d) => ({ ...d, owner_name: d.owner_id ? owners.get(d.owner_id) ?? null : null }));
}

export async function getDeal(wsId: string, id: string): Promise<DealRow | undefined> {
  return row<DealRow>('getDeal', supabase().from('deals').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function createDeal(wsId: string, v: Partial<DealRow>): Promise<string> {
  const created = await row<{ id: string }>('createDeal', supabase().from('deals').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateDeal(wsId: string, id: string, v: Partial<DealRow>): Promise<number> {
  const res = await supabase().from('deals').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateDeal', res.error);
  return (res.data ?? []).length;
}

export async function dealsByStage(wsId: string): Promise<Array<{ stage: string; n: number }>> {
  const rs = await rows<{ stage: string }>('dealsByStage', supabase().from('deals').select('stage').eq('workspace_id', wsId));
  const map = new Map<string, number>();
  for (const r of rs) map.set(r.stage, (map.get(r.stage) ?? 0) + 1);
  return [...map.entries()].map(([stage, n]) => ({ stage, n }));
}

export async function listOpenDealsWithLead(wsId: string): Promise<
  Array<{ id: string; title: string; amount: number; currency: string; stage: string; company_name: string | null }>
> {
  const ds = await rows<DealRow>(
    'listOpenDealsWithLead',
    supabase().from('deals').select('*').eq('workspace_id', wsId).not('stage', 'in', '("Closed Won","Closed Lost")').order('created_at', { ascending: false }).limit(8),
  );
  const leads = await leadNames(wsId, ds.map((d) => d.lead_id));
  return ds.map((d) => ({ id: d.id, title: d.title, amount: d.amount, currency: d.currency, stage: d.stage, company_name: leads.get(d.lead_id) ?? null }));
}

export interface DealStageRow {
  id: string;
  workspace_id: string;
  name: string;
  position: number;
  probability_default: number;
  kind: string;
}

export async function listDealStages(wsId: string): Promise<DealStageRow[]> {
  return rows('listDealStages', supabase().from('deal_stages').select('*').eq('workspace_id', wsId).order('position'));
}

// -------------------------------------------------------------- activities ---

export interface ActivityRow {
  id: string;
  workspace_id: string;
  lead_id: string | null;
  deal_id: string | null;
  user_id: string | null;
  type: string;
  channel: string | null;
  summary: string;
  outcome: string | null;
  timestamp: string;
}

export async function listActivitiesByLead(wsId: string, leadId: string): Promise<Array<ActivityRow & { user_name: string | null }>> {
  const as = await rows<ActivityRow>('listActivitiesByLead', supabase().from('activities').select('*').eq('workspace_id', wsId).eq('lead_id', leadId).order('timestamp', { ascending: false }).limit(50));
  const users = await userNames(wsId, as.map((a) => a.user_id ?? ''));
  return as.map((a) => ({ ...a, user_name: a.user_id ? users.get(a.user_id) ?? null : null }));
}

export async function listRecentActivities(wsId: string): Promise<Array<ActivityRow & { company_name: string | null }>> {
  const as = await rows<ActivityRow>('listRecentActivities', supabase().from('activities').select('*').eq('workspace_id', wsId).order('timestamp', { ascending: false }).limit(8));
  const leads = await leadNames(wsId, as.map((a) => a.lead_id ?? ''));
  return as.map((a) => ({ ...a, company_name: a.lead_id ? leads.get(a.lead_id) ?? null : null }));
}

export async function createActivity(wsId: string, v: Partial<ActivityRow>): Promise<string> {
  const created = await row<{ id: string }>('createActivity', supabase().from('activities').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function countActivitiesByType(wsId: string): Promise<Array<{ type: string; n: number }>> {
  const rs = await rows<{ type: string }>('countActivitiesByType', supabase().from('activities').select('type').eq('workspace_id', wsId));
  const map = new Map<string, number>();
  for (const r of rs) map.set(r.type, (map.get(r.type) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n }));
}

// ------------------------------------------------------------------ tasks ---

export interface TaskRow {
  id: string;
  workspace_id: string;
  title: string;
  description: string | null;
  lead_id: string | null;
  assigned_to: string | null;
  due_at: string | null;
  status: string;
  priority: string;
  source: string;
  created_at: string;
  updated_at: string;
}

export async function listTasks(wsId: string): Promise<Array<TaskRow & { company_name: string | null; assignee_name: string | null }>> {
  const ts = await rows<TaskRow>('listTasks', supabase().from('tasks').select('*').eq('workspace_id', wsId).order('due_at').order('created_at', { ascending: false }));
  const leads = await leadNames(wsId, ts.map((t) => t.lead_id ?? ''));
  const users = await userNames(wsId, ts.map((t) => t.assigned_to ?? ''));
  return ts.map((t) => ({
    ...t,
    company_name: t.lead_id ? leads.get(t.lead_id) ?? null : null,
    assignee_name: t.assigned_to ? users.get(t.assigned_to) ?? null : null,
  }));
}

export async function listTasksByLead(wsId: string, leadId: string): Promise<TaskRow[]> {
  return rows('listTasksByLead', supabase().from('tasks').select('*').eq('workspace_id', wsId).eq('lead_id', leadId).order('due_at'));
}

export async function createTask(wsId: string, v: Partial<TaskRow>): Promise<string> {
  const created = await row<{ id: string }>('createTask', supabase().from('tasks').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateTask(wsId: string, id: string, v: Partial<TaskRow>): Promise<number> {
  const res = await supabase().from('tasks').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateTask', res.error);
  return (res.data ?? []).length;
}

export async function taskStats(wsId: string, today: string): Promise<{ open: number; dueToday: number; overdue: number }> {
  const rs = await rows<{ status: string; due_at: string | null }>(
    'taskStats',
    supabase().from('tasks').select('status, due_at').eq('workspace_id', wsId).eq('status', 'open'),
  );
  let dueToday = 0;
  let overdue = 0;
  for (const r of rs) {
    const day = r.due_at?.slice(0, 10) ?? '';
    if (day === today) dueToday += 1;
    else if (day && day < today) overdue += 1;
  }
  return { open: rs.length, dueToday, overdue };
}

export async function listOpenTasksUpcoming(wsId: string): Promise<Array<{ id: string; title: string; due_at: string | null; priority: string; company_name: string | null }>> {
  const ts = await rows<TaskRow>('listOpenTasksUpcoming', supabase().from('tasks').select('*').eq('workspace_id', wsId).eq('status', 'open').order('due_at').limit(8));
  const leads = await leadNames(wsId, ts.map((t) => t.lead_id ?? ''));
  return ts.map((t) => ({ id: t.id, title: t.title, due_at: t.due_at, priority: t.priority, company_name: t.lead_id ? leads.get(t.lead_id) ?? null : null }));
}

// ------------------------------------------------------------------ audits ---

export interface AuditRow {
  id: string;
  workspace_id: string;
  lead_id: string;
  website_url: string;
  observations_json: string | unknown[];
  recommendations_json: string | unknown[];
  outreach_angle: string | null;
  ai_model: string;
  reviewed_by: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export async function listAudits(wsId: string): Promise<Array<AuditRow & { company_name: string | null }>> {
  const as = await rows<AuditRow>('listAudits', supabase().from('audits').select('*').eq('workspace_id', wsId).order('created_at', { ascending: false }));
  const leads = await leadNames(wsId, as.map((a) => a.lead_id));
  return as.map((a) => ({ ...a, company_name: leads.get(a.lead_id) ?? null }));
}

export async function listAuditsByLead(wsId: string, leadId: string): Promise<AuditRow[]> {
  return rows('listAuditsByLead', supabase().from('audits').select('*').eq('workspace_id', wsId).eq('lead_id', leadId).order('created_at', { ascending: false }));
}

export async function getAudit(wsId: string, id: string): Promise<AuditRow | undefined> {
  return row<AuditRow>('getAudit', supabase().from('audits').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function createAudit(wsId: string, v: Partial<AuditRow>): Promise<string> {
  const created = await row<{ id: string }>('createAudit', supabase().from('audits').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateAudit(wsId: string, id: string, v: Partial<AuditRow>): Promise<number> {
  const res = await supabase().from('audits').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateAudit', res.error);
  return (res.data ?? []).length;
}

// ------------------------------------------------------------- templates ---

export interface TemplateRow {
  id: string;
  workspace_id: string;
  name: string;
  category: string;
  channel: string;
  subject: string;
  body: string;
  created_at: string;
  updated_at: string;
}

export async function listTemplates(wsId: string): Promise<TemplateRow[]> {
  return rows('listTemplates', supabase().from('templates').select('*').eq('workspace_id', wsId).order('category').order('name'));
}

export async function getTemplate(wsId: string, id: string): Promise<TemplateRow | undefined> {
  return row<TemplateRow>('getTemplate', supabase().from('templates').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function createTemplate(wsId: string, v: Partial<TemplateRow>): Promise<string> {
  const created = await row<{ id: string }>('createTemplate', supabase().from('templates').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateTemplate(wsId: string, id: string, v: Partial<TemplateRow>): Promise<number> {
  const res = await supabase().from('templates').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateTemplate', res.error);
  return (res.data ?? []).length;
}

export async function deleteTemplate(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('templates').delete().eq('workspace_id', wsId).eq('id', id));
}

// ------------------------------------------------------ outreach messages ---

export interface OutreachRow {
  id: string;
  workspace_id: string;
  lead_id: string;
  contact_id: string | null;
  channel: string;
  template_id: string | null;
  subject: string;
  draft: string;
  approval_status: string;
  sent_at: string | null;
  reply_status: string;
  do_not_contact_blocked: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export async function listOutreach(wsId: string): Promise<Array<OutreachRow & { company_name: string | null; contact_name: string | null }>> {
  const os = await rows<OutreachRow>('listOutreach', supabase().from('outreach_messages').select('*').eq('workspace_id', wsId).order('created_at', { ascending: false }));
  const leads = await leadNames(wsId, os.map((o) => o.lead_id));
  const contacts = await rows<{ id: string; name: string }>(
    'listOutreach.c',
    supabase().from('contacts').select('id, name').eq('workspace_id', wsId).in('id', os.map((o) => o.contact_id ?? '')),
  );
  const cmap = new Map(contacts.map((c) => [c.id, c.name]));
  return os.map((o) => ({ ...o, company_name: leads.get(o.lead_id) ?? null, contact_name: o.contact_id ? cmap.get(o.contact_id) ?? null : null }));
}

export async function getOutreach(wsId: string, id: string): Promise<OutreachRow | undefined> {
  return row<OutreachRow>('getOutreach', supabase().from('outreach_messages').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function createOutreach(wsId: string, v: Partial<OutreachRow>): Promise<string> {
  const created = await row<{ id: string }>('createOutreach', supabase().from('outreach_messages').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateOutreach(wsId: string, id: string, v: Partial<OutreachRow>): Promise<number> {
  const res = await supabase().from('outreach_messages').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateOutreach', res.error);
  return (res.data ?? []).length;
}

/** Automation: approved, sent, no reply (follow-up trigger source). */
export async function listSentWithoutReply(wsId: string): Promise<
  Array<{ id: string; lead_id: string; sent_at: string | null; owner_id: string | null; company_name: string }>
> {
  const os = await rows<OutreachRow>(
    'listSentWithoutReply',
    supabase().from('outreach_messages').select('*').eq('workspace_id', wsId).eq('approval_status', 'sent').not('sent_at', 'is', null).eq('reply_status', 'none'),
  );
  const leads = await rows<{ id: string; owner_id: string | null; company_name: string }>(
    'listSentWithoutReply.l',
    supabase().from('leads').select('id, owner_id, company_name').eq('workspace_id', wsId).in('id', os.map((o) => o.lead_id)),
  );
  const lmap = new Map(leads.map((l) => [l.id, l]));
  return os.map((o) => ({
    id: o.id,
    lead_id: o.lead_id,
    sent_at: o.sent_at,
    owner_id: lmap.get(o.lead_id)?.owner_id ?? null,
    company_name: lmap.get(o.lead_id)?.company_name ?? '',
  }));
}

// --------------------------------------------------------------- meetings ---

export interface MeetingRow {
  id: string;
  workspace_id: string;
  lead_id: string | null;
  deal_id: string | null;
  title: string;
  start_at: string;
  end_at: string | null;
  timezone: string;
  attendee: string | null;
  meeting_link: string | null;
  booking_link: string | null;
  notes: string | null;
  outcome: string | null;
  booking_status: string;
  created_at: string;
  updated_at: string;
}

export async function listMeetings(wsId: string): Promise<Array<MeetingRow & { company_name: string | null }>> {
  const ms = await rows<MeetingRow>('listMeetings', supabase().from('meetings').select('*').eq('workspace_id', wsId).order('start_at', { ascending: false }));
  const leads = await leadNames(wsId, ms.map((m) => m.lead_id ?? ''));
  return ms.map((m) => ({ ...m, company_name: m.lead_id ? leads.get(m.lead_id) ?? null : null }));
}

export async function listMeetingsByLead(wsId: string, leadId: string): Promise<MeetingRow[]> {
  return rows('listMeetingsByLead', supabase().from('meetings').select('*').eq('workspace_id', wsId).eq('lead_id', leadId).order('start_at', { ascending: false }));
}

export async function listUpcomingMeetings(wsId: string): Promise<Array<{ id: string; title: string; start_at: string; booking_status: string; company_name: string | null }>> {
  const ms = await rows<MeetingRow>(
    'listUpcomingMeetings',
    supabase().from('meetings').select('*').eq('workspace_id', wsId).gte('start_at', new Date().toISOString()).order('start_at').limit(5),
  );
  const leads = await leadNames(wsId, ms.map((m) => m.lead_id ?? ''));
  return ms.map((m) => ({ id: m.id, title: m.title, start_at: m.start_at, booking_status: m.booking_status, company_name: m.lead_id ? leads.get(m.lead_id) ?? null : null }));
}

export async function countUpcomingMeetings(wsId: string, since: string): Promise<number> {
  const res = await supabase()
    .from('meetings')
    .select('*', { count: 'exact', head: true })
    .eq('workspace_id', wsId)
    .gte('start_at', since)
    .in('booking_status', ['scheduled', 'confirmed']);
  if (res.error) err('countUpcomingMeetings', res.error);
  return res.count ?? 0;
}

export async function createMeeting(wsId: string, v: Partial<MeetingRow>): Promise<string> {
  const created = await row<{ id: string }>('createMeeting', supabase().from('meetings').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateMeeting(wsId: string, id: string, v: Partial<MeetingRow>): Promise<number> {
  const res = await supabase().from('meetings').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateMeeting', res.error);
  return (res.data ?? []).length;
}

// -------------------------------------------------------------- proposals ---

export interface ProposalRow {
  id: string;
  workspace_id: string;
  deal_id: string;
  lead_id: string | null;
  version: number;
  amount: number;
  currency: string;
  status: string;
  file_url: string | null;
  sent_at: string | null;
  valid_until: string | null;
  created_at: string;
  updated_at: string;
}

export async function listProposals(wsId: string): Promise<Array<ProposalRow & { deal_title: string | null; company_name: string | null }>> {
  const ps = await rows<ProposalRow>('listProposals', supabase().from('proposals').select('*').eq('workspace_id', wsId).order('created_at', { ascending: false }));
  const deals = await rows<{ id: string; title: string; lead_id: string }>(
    'listProposals.d',
    supabase().from('deals').select('id, title, lead_id').eq('workspace_id', wsId).in('id', ps.map((p) => p.deal_id)),
  );
  const leads = await leadNames(wsId, ps.map((p) => p.lead_id ?? ''));
  const dmap = new Map(deals.map((d) => [d.id, d]));
  return ps.map((p) => ({
    ...p,
    deal_title: dmap.get(p.deal_id)?.title ?? null,
    company_name: p.lead_id ? leads.get(p.lead_id) ?? null : null,
  }));
}

export async function listProposalsByDeal(wsId: string, dealId: string): Promise<ProposalRow[]> {
  return rows('listProposalsByDeal', supabase().from('proposals').select('*').eq('workspace_id', wsId).eq('deal_id', dealId).order('version', { ascending: false }));
}

export async function createProposal(wsId: string, v: Partial<ProposalRow>): Promise<string> {
  const created = await row<{ id: string }>('createProposal', supabase().from('proposals').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateProposal(wsId: string, id: string, v: Partial<ProposalRow>): Promise<number> {
  const res = await supabase().from('proposals').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateProposal', res.error);
  return (res.data ?? []).length;
}

// ---------------------------------------------------------------- clients ---

export interface ClientRow {
  id: string;
  workspace_id: string;
  lead_id: string | null;
  deal_id: string | null;
  name: string;
  services: string;
  scope: string;
  promised_deadline: string | null;
  retainer_amount: number;
  currency: string;
  billing_cycle: string;
  status: string;
  onboarded_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function listClients(wsId: string): Promise<Array<ClientRow & { company_name: string | null }>> {
  const cs = await rows<ClientRow>('listClients', supabase().from('clients').select('*').eq('workspace_id', wsId).order('created_at', { ascending: false }));
  const leads = await leadNames(wsId, cs.map((c) => c.lead_id ?? ''));
  return cs.map((c) => ({ ...c, company_name: c.lead_id ? leads.get(c.lead_id) ?? null : null }));
}

export async function getClient(wsId: string, id: string): Promise<ClientRow | undefined> {
  return row<ClientRow>('getClient', supabase().from('clients').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function createClient(wsId: string, v: Partial<ClientRow>): Promise<string> {
  const created = await row<{ id: string }>('createClient', supabase().from('clients').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateClient(wsId: string, id: string, v: Partial<ClientRow>): Promise<number> {
  const res = await supabase().from('clients').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateClient', res.error);
  return (res.data ?? []).length;
}

export async function clientRevenueRows(wsId: string): Promise<Array<{ currency: string; retainer_amount: number; billing_cycle: string }>> {
  return rows('clientRevenueRows', supabase().from('clients').select('currency, retainer_amount, billing_cycle').eq('workspace_id', wsId));
}

// -------------------------------------------------------- onboarding items ---

export interface OnboardingRow {
  id: string;
  workspace_id: string;
  client_id: string;
  title: string;
  status: string;
  due_at: string | null;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
}

export async function listOnboarding(wsId: string, clientId: string): Promise<OnboardingRow[]> {
  return rows('listOnboarding', supabase().from('onboarding_items').select('*').eq('workspace_id', wsId).eq('client_id', clientId).order('created_at'));
}

export async function createOnboarding(wsId: string, v: Partial<OnboardingRow>): Promise<void> {
  unwrap(await supabase().from('onboarding_items').insert({ ...v, workspace_id: wsId }));
}

export async function updateOnboarding(wsId: string, id: string, v: Partial<OnboardingRow>): Promise<number> {
  const res = await supabase().from('onboarding_items').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateOnboarding', res.error);
  return (res.data ?? []).length;
}

// ---------------------------------------------------------------- invoices ---

export interface InvoiceRow {
  id: string;
  workspace_id: string;
  client_id: string;
  invoice_number: string;
  amount: number;
  currency: string;
  issue_date: string | null;
  due_date: string | null;
  status: string;
  paid_at: string | null;
  payment_reference: string | null;
  notes: string | null;
  is_recurring_retainer: boolean;
  created_at: string;
  updated_at: string;
}

export async function listInvoices(wsId: string): Promise<Array<InvoiceRow & { client_name: string | null }>> {
  const is = await rows<InvoiceRow>('listInvoices', supabase().from('invoices').select('*').eq('workspace_id', wsId).order('due_date', { ascending: false }));
  const cs = await rows<{ id: string; name: string }>(
    'listInvoices.c',
    supabase().from('clients').select('id, name').eq('workspace_id', wsId).in('id', is.map((i) => i.client_id)),
  );
  const cmap = new Map(cs.map((c) => [c.id, c.name]));
  return is.map((i) => ({ ...i, client_name: cmap.get(i.client_id) ?? null }));
}

export async function listInvoicesByClient(wsId: string, clientId: string): Promise<InvoiceRow[]> {
  return rows('listInvoicesByClient', supabase().from('invoices').select('*').eq('workspace_id', wsId).eq('client_id', clientId).order('due_date', { ascending: false }));
}

export async function getInvoice(wsId: string, id: string): Promise<InvoiceRow | undefined> {
  return row<InvoiceRow>('getInvoice', supabase().from('invoices').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function createInvoice(wsId: string, v: Partial<InvoiceRow>): Promise<string> {
  const created = await row<{ id: string }>('createInvoice', supabase().from('invoices').insert({ ...v, workspace_id: wsId }).select('id').limit(1));
  return created!.id;
}

export async function updateInvoice(wsId: string, id: string, v: Partial<InvoiceRow>): Promise<number> {
  const res = await supabase().from('invoices').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateInvoice', res.error);
  return (res.data ?? []).length;
}

export async function invoiceNumberExists(wsId: string, invoiceNumber: string): Promise<boolean> {
  const res = await supabase().from('invoices').select('id', { count: 'exact', head: true }).eq('workspace_id', wsId).eq('invoice_number', invoiceNumber);
  if (res.error) err('invoiceNumberExists', res.error);
  return (res.count ?? 0) > 0;
}

export async function paidInvoiceRows(wsId: string): Promise<Array<{ currency: string; amount: number; paid_at: string | null; issue_date: string | null }>> {
  return rows('paidInvoiceRows', supabase().from('invoices').select('currency, amount, paid_at, issue_date').eq('workspace_id', wsId).eq('status', 'paid'));
}

export async function invoiceCurrencyRows(wsId: string): Promise<Array<{ currency: string; amount: number }>> {
  return rows('invoiceCurrencyRows', supabase().from('invoices').select('currency, amount').eq('workspace_id', wsId));
}

// -------------------------------------------------------- scoring & rules ---

export interface ScoringRuleRow {
  id: string;
  workspace_id: string;
  name: string;
  field: string;
  operator: string;
  value: string;
  points: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export async function listScoringRules(wsId: string): Promise<ScoringRuleRow[]> {
  return rows('listScoringRules', supabase().from('scoring_rules').select('*').eq('workspace_id', wsId).order('created_at'));
}

export async function listActiveScoringRules(wsId: string): Promise<ScoringRuleRow[]> {
  return rows('listActiveScoringRules', supabase().from('scoring_rules').select('*').eq('workspace_id', wsId).eq('active', true));
}

export async function createScoringRule(wsId: string, v: Partial<ScoringRuleRow>): Promise<void> {
  unwrap(await supabase().from('scoring_rules').insert({ ...v, workspace_id: wsId }));
}

export async function updateScoringRule(wsId: string, id: string, v: Partial<ScoringRuleRow>): Promise<number> {
  const res = await supabase().from('scoring_rules').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateScoringRule', res.error);
  return (res.data ?? []).length;
}

export async function deleteScoringRule(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('scoring_rules').delete().eq('workspace_id', wsId).eq('id', id));
}

export interface AutomationRuleRow {
  id: string;
  workspace_id: string;
  name: string;
  trigger: string;
  conditions_json: string | unknown[];
  actions_json: string | unknown[];
  delay_seconds: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export async function listAutomationRules(wsId: string): Promise<AutomationRuleRow[]> {
  return rows('listAutomationRules', supabase().from('automation_rules').select('*').eq('workspace_id', wsId).order('created_at'));
}

export async function listActiveAutomationRules(wsId: string): Promise<AutomationRuleRow[]> {
  return rows('listActiveAutomationRules', supabase().from('automation_rules').select('*').eq('workspace_id', wsId).eq('active', true));
}

export async function createAutomationRule(wsId: string, v: Partial<AutomationRuleRow>): Promise<void> {
  unwrap(await supabase().from('automation_rules').insert({ ...v, workspace_id: wsId }));
}

export async function updateAutomationRule(wsId: string, id: string, v: Partial<AutomationRuleRow>): Promise<number> {
  const res = await supabase().from('automation_rules').update(v).eq('workspace_id', wsId).eq('id', id).select('id');
  if (res.error) err('updateAutomationRule', res.error);
  return (res.data ?? []).length;
}

export async function deleteAutomationRule(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('automation_rules').delete().eq('workspace_id', wsId).eq('id', id));
}

export async function countActiveAutomationRules(wsId: string): Promise<number> {
  const res = await supabase().from('automation_rules').select('*', { count: 'exact', head: true }).eq('workspace_id', wsId).eq('active', true);
  if (res.error) err('countActiveAutomationRules', res.error);
  return res.count ?? 0;
}

export interface AutomationRunRow {
  id: string;
  workspace_id: string;
  rule_id: string;
  record_id: string;
  record_type: string;
  status: string;
  attempts: number;
  idempotency_key: string;
  result_summary: string | null;
  started_at: string;
  completed_at: string | null;
  error_log: string | null;
}

export async function listAutomationRuns(wsId: string): Promise<Array<AutomationRunRow & { rule_name: string | null }>> {
  const rs = await rows<AutomationRunRow>('listAutomationRuns', supabase().from('automation_runs').select('*').eq('workspace_id', wsId).order('started_at', { ascending: false }).limit(30));
  const rules = await rows<{ id: string; name: string }>(
    'listAutomationRuns.r',
    supabase().from('automation_rules').select('id, name').eq('workspace_id', wsId).in('id', rs.map((r) => r.rule_id)),
  );
  const rmap = new Map(rules.map((r) => [r.id, r.name]));
  return rs.map((r) => ({ ...r, rule_name: rmap.get(r.rule_id) ?? null }));
}

export async function automationRunByKey(wsId: string, idempotencyKey: string): Promise<AutomationRunRow | undefined> {
  return row<AutomationRunRow>('automationRunByKey', supabase().from('automation_runs').select('*').eq('workspace_id', wsId).eq('idempotency_key', idempotencyKey).limit(1));
}

export async function createAutomationRun(wsId: string, v: Partial<AutomationRunRow>): Promise<void> {
  unwrap(await supabase().from('automation_runs').insert({ ...v, workspace_id: wsId }));
}

export async function updateAutomationRun(wsId: string, id: string, v: Partial<AutomationRunRow>): Promise<void> {
  unwrap(await supabase().from('automation_runs').update(v).eq('workspace_id', wsId).eq('id', id));
}

// ------------------------------------------------------------- audit logs ---

export interface AuditLogRow {
  id: string;
  workspace_id: string | null;
  user_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  detail_json: string | Row;
  timestamp: string;
}

export async function listAuditLogs(wsId: string, includeGlobal: boolean): Promise<Array<AuditLogRow & { user_name: string | null }>> {
  let q = supabase().from('audit_logs').select('*');
  q = includeGlobal ? q.or(`workspace_id.eq.${wsId},workspace_id.is.null`) : q.eq('workspace_id', wsId);
  const ls = await rows<AuditLogRow>('listAuditLogs', q.order('timestamp', { ascending: false }).limit(200));
  const users = await userNames(wsId, ls.map((l) => l.user_id ?? ''));
  return ls.map((l) => ({ ...l, user_name: l.user_id ? users.get(l.user_id) ?? null : null }));
}

export async function createAuditLog(wsId: string | null, v: Partial<AuditLogRow>): Promise<void> {
  const detail = v.detail_json && typeof v.detail_json === 'object' ? redact(v.detail_json as Record<string, unknown>) : v.detail_json;
  unwrap(await supabase().from('audit_logs').insert({ ...v, detail_json: detail, workspace_id: wsId }));
}

// ------------------------------------------------------- notifications ---

export interface NotificationRow {
  id: string;
  workspace_id: string;
  user_id: string;
  message: string;
  link: string | null;
  read: boolean;
  created_at: string;
}

export async function listNotifications(wsId: string, userId: string): Promise<NotificationRow[]> {
  return rows('listNotifications', supabase().from('notifications').select('*').eq('workspace_id', wsId).eq('user_id', userId).eq('read', false).order('created_at', { ascending: false }).limit(20));
}

export async function createNotification(wsId: string, v: Partial<NotificationRow>): Promise<void> {
  unwrap(await supabase().from('notifications').insert({ ...v, workspace_id: wsId }));
}

export async function markNotificationsRead(wsId: string, userId: string): Promise<void> {
  unwrap(await supabase().from('notifications').update({ read: true }).eq('workspace_id', wsId).eq('user_id', userId));
}

// --------------------------------------------------------------- settings ---

export async function getSetting(wsId: string, key: string): Promise<string | undefined> {
  const r = await row<{ value: string }>('getSetting', supabase().from('settings').select('value').eq('workspace_id', wsId).eq('key', key).limit(1));
  return r?.value;
}

export async function setSetting(wsId: string, key: string, value: string): Promise<void> {
  unwrap(await supabase().from('settings').upsert({ workspace_id: wsId, key, value }, { onConflict: 'workspace_id,key' }));
}

export async function listSettings(wsId: string): Promise<Array<{ key: string; value: string }>> {
  return rows('listSettings', supabase().from('settings').select('key, value').eq('workspace_id', wsId).order('key'));
}

// ------------------------------------------------------------ dashboard ---

export async function dashboardRevenue(wsId: string): Promise<Array<{ currency: string; total: number }>> {
  const rs = await paidInvoiceRows(wsId);
  const map = new Map<string, number>();
  for (const r of rs) map.set(r.currency, (map.get(r.currency) ?? 0) + Number(r.amount));
  return [...map.entries()].map(([currency, total]) => ({ currency, total }));
}

/** Revenue by month (paid invoices; MRR view uses is_recurring_retainer rows). */
export async function revenueByMonth(wsId: string): Promise<Array<{ ym: string; currency: string; total: number }>> {
  const rs = await paidInvoiceRows(wsId);
  const map = new Map<string, { ym: string; currency: string; total: number }>();
  for (const r of rs) {
    const ym = (r.paid_at ?? r.issue_date ?? '').slice(0, 7);
    const k = `${ym}|${r.currency}`;
    const e = map.get(k) ?? { ym, currency: r.currency, total: 0 };
    e.total += Number(r.amount);
    map.set(k, e);
  }
  return [...map.values()].sort((a, b) => (a.ym < b.ym ? -1 : 1));
}

export async function deleteSessionsByUser(userId: string): Promise<void> {
  unwrap(await supabase().from('sessions').delete().eq('user_id', userId));
}

// ------------------------------------------------------- handler helpers ---

export async function findLeadByDomain(wsId: string, domain: string): Promise<{ id: string; company_name: string } | undefined> {
  return row('findLeadByDomain', supabase().from('leads').select('id, company_name').eq('workspace_id', wsId).eq('domain', domain).eq('archived', false).limit(1));
}

export async function findLeadByContactEmail(wsId: string, email: string): Promise<{ company_name: string } | undefined> {
  const c = await findContactByEmail(wsId, email);
  if (!c) return undefined;
  const l = await row<{ company_name: string }>('findLeadByContactEmail', supabase().from('leads').select('company_name').eq('workspace_id', wsId).eq('id', c.lead_id).limit(1));
  return l;
}

export async function updateLeadsBulk(wsId: string, ids: string[], v: Partial<LeadRow>): Promise<void> {
  unwrap(await supabase().from('leads').update(v).eq('workspace_id', wsId).in('id', ids));
}

export async function deleteLeadCascade(wsId: string, leadId: string): Promise<void> {
  for (const t of ['contacts', 'activities', 'tasks', 'audits', 'outreach_messages', 'meetings', 'proposals']) {
    unwrap(await supabase().from(t).delete().eq('workspace_id', wsId).eq('lead_id', leadId));
  }
  unwrap(await supabase().from('deals').delete().eq('workspace_id', wsId).eq('lead_id', leadId));
  unwrap(await supabase().from('leads').delete().eq('workspace_id', wsId).eq('id', leadId));
}

export async function deleteContact(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('contacts').delete().eq('workspace_id', wsId).eq('id', id));
}

export async function listLeadsForExport(wsId: string): Promise<Array<LeadRow & { owner_name: string | null }>> {
  const ls = await rows<LeadRow>('listLeadsForExport', supabase().from('leads').select('*').eq('workspace_id', wsId).eq('archived', false).order('created_at', { ascending: false }));
  const owners = await userNames(wsId, ls.map((l) => l.owner_id ?? ''));
  return ls.map((l) => ({ ...l, owner_name: l.owner_id ? owners.get(l.owner_id) ?? null : null }));
}

export async function deleteDeal(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('deals').delete().eq('workspace_id', wsId).eq('id', id));
}

export async function deleteTask(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('tasks').delete().eq('workspace_id', wsId).eq('id', id));
}

export async function deleteMeeting(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('meetings').delete().eq('workspace_id', wsId).eq('id', id));
}

export async function deleteInvoice(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('invoices').delete().eq('workspace_id', wsId).eq('id', id));
}

export async function countInvoices(wsId: string): Promise<number> {
  const res = await supabase().from('invoices').select('*', { count: 'exact', head: true }).eq('workspace_id', wsId);
  if (res.error) err('countInvoices', res.error);
  return res.count ?? 0;
}

export async function getProposal(wsId: string, id: string): Promise<ProposalRow | undefined> {
  return row<ProposalRow>('getProposal', supabase().from('proposals').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function getMeeting(wsId: string, id: string): Promise<MeetingRow | undefined> {
  return row<MeetingRow>('getMeeting', supabase().from('meetings').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function getTask(wsId: string, id: string): Promise<TaskRow | undefined> {
  return row<TaskRow>('getTask', supabase().from('tasks').select('*').eq('workspace_id', wsId).eq('id', id).limit(1));
}

export async function deleteOutreach(wsId: string, id: string): Promise<void> {
  unwrap(await supabase().from('outreach_messages').delete().eq('workspace_id', wsId).eq('id', id));
}

export async function getWorkspaceBySlug(slug: string): Promise<{ id: string } | undefined> {
  return row('getWorkspaceBySlug', supabase().from('workspaces').select('id').eq('slug', slug).limit(1));
}

export async function createDealStage(wsId: string, v: Partial<DealStageRow>): Promise<void> {
  unwrap(await supabase().from('deal_stages').insert({ ...v, workspace_id: wsId }));
}

// ------------------------------------------------------- seed bootstrap ---

/** Trusted bootstrap insert (seed/admin only): values carry explicit ids and
 *  workspace_id; never built from user input. */
export async function seedInsert(table: string, values: Row): Promise<void> {
  unwrap(await supabase().from(table).insert(values));
}

export async function isSeeded(): Promise<boolean> {
  const res = await supabase().from('users').select('*', { count: 'exact', head: true });
  if (res.error) err('isSeeded', res.error);
  return (res.count ?? 0) > 0;
}

export async function listClientsLite(wsId: string): Promise<Array<{ id: string; name: string }>> {
  return rows('listClientsLite', supabase().from('clients').select('id, name').eq('workspace_id', wsId).order('name'));
}

export async function listActiveRetainerClients(wsId: string): Promise<Array<{ currency: string; retainer_amount: number }>> {
  return rows('listActiveRetainerClients', supabase().from('clients').select('currency, retainer_amount').eq('workspace_id', wsId).eq('status', 'active').in('billing_cycle', ['monthly', 'quarterly', 'yearly']));
}

export async function listOpenDealAmounts(wsId: string): Promise<Array<{ currency: string; amount: number }>> {
  return rows('listOpenDealAmounts', supabase().from('deals').select('currency, amount').eq('workspace_id', wsId).not('stage', 'in', '("Won","Lost")'));
}

export async function listOnboardingAll(wsId: string): Promise<Array<{ id: string; client_id: string; title: string; status: string; due_at: string | null }>> {
  return rows('listOnboardingAll', supabase().from('onboarding_items').select('id, client_id, title, status, due_at').eq('workspace_id', wsId).order('due_at'));
}

export async function listDealsLite(wsId: string): Promise<Array<{ id: string; title: string; amount: number; currency: string }>> {
  return rows('listDealsLite', supabase().from('deals').select('id, title, amount, currency').eq('workspace_id', wsId).order('created_at', { ascending: false }));
}

export async function listOutreachByLead(wsId: string, leadId: string): Promise<OutreachRow[]> {
  return rows('listOutreachByLead', supabase().from('outreach_messages').select('*').eq('workspace_id', wsId).eq('lead_id', leadId).order('created_at', { ascending: false }));
}
