import crypto from 'node:crypto';
import {
  automationRunByKey, createActivity, createAutomationRun, createClient, createContact as _unusedContact,
  createOnboarding, createOutreach, createTask, listActiveAutomationRules,
  listContactsByLead, listSentWithoutReply, nowIso, updateAutomationRun, updateDeal, updateInvoice, updateLead,
} from './data';
import { notify } from './api';
import type { SessionContext } from './auth';
import { ONBOARDING_CHECKLIST } from './types';

/**
 * Automation engine (Developer Brief section 9).
 * Triggers fire from application events; conditions filter; actions execute
 * through a small action runner. Safety: idempotency keys prevent duplicate jobs,
 * attempts are limited, failures are logged, workspace timezone is respected and
 * rules can be paused. Emails are never sent automatically by the MVP engine —
 * it creates drafts that require human approval.
 */

export interface AutomationRule {
  id: string;
  workspace_id: string;
  name: string;
  trigger: string;
  conditions_json: string;
  actions_json: string;
  delay_seconds: number;
  active: boolean;
}

export interface Condition { field: string; operator: string; value: string }
export interface Action { type: string; [k: string]: unknown }

export const TRIGGERS = [
  'lead_created', 'lead_status_changed', 'audit_approved', 'outreach_logged',
  'meeting_booked', 'proposal_sent', 'deal_won', 'invoice_due',
] as const;

const MAX_ATTEMPTS = 3;

function condMatches(c: Condition, ctx: Record<string, unknown>): boolean {
  const actual = String(ctx[c.field] ?? '').toLowerCase();
  const expected = String(c.value ?? '').toLowerCase();
  switch (c.operator) {
    case 'equals': return actual === expected;
    case 'not_equals': return actual !== expected;
    case 'contains': return expected !== '' && actual.includes(expected);
    case 'not_empty': return actual.trim() !== '';
    case 'days_passed': {
      const d = ctx[c.field];
      if (!d) return false;
      const days = (Date.now() - new Date(String(d)).getTime()) / 86400000;
      return days >= Number(c.value || 0);
    }
    default: return false;
  }
}

export function conditionsMet(rule: AutomationRule, ctx: Record<string, unknown>): boolean {
  let conds: Condition[] = [];
  try { conds = JSON.parse(rule.conditions_json || '[]'); } catch { conds = []; }
  return conds.every((c) => condMatches(c, ctx));
}

function jsonList(v: string | unknown[]): unknown[] {
  if (Array.isArray(v)) return v;
  try { return JSON.parse(v || '[]'); } catch { return []; }
}

/** Action runner. Every action is workspace-scoped (via data layer) and logged. */
async function runAction(
  rule: AutomationRule, action: Action, ctx: Record<string, unknown>, actor: SessionContext | null,
): Promise<string> {
  const ws = rule.workspace_id;
  switch (action.type) {
    case 'assign_owner': {
      const owner = String(action.owner_id || ctx.owner_id || '');
      if (!owner) return 'no owner to assign';
      if (ctx.lead_id) await updateLead(ws, String(ctx.lead_id), { owner_id: owner, updated_at: nowIso() });
      return `assigned owner ${owner}`;
    }
    case 'create_task': {
      const assigned = String(action.assigned_to || ctx.owner_id || actor?.user.id || '');
      await createTask(ws, {
        title: fill(String(action.title || 'Automation task'), ctx),
        description: fill(String(action.description || `Created by automation "${rule.name}"`), ctx),
        lead_id: (ctx.lead_id as string) ?? null,
        assigned_to: assigned || null,
        due_at: action.due_in_days ? new Date(Date.now() + Number(action.due_in_days) * 86400000).toISOString() : ((action.due_at as string) ?? null),
        status: 'open', priority: String(action.priority || 'medium'), source: 'automation',
      });
      return 'task created';
    }
    case 'notify': {
      const uid = String(action.user_id || ctx.owner_id || actor?.user.id || '');
      if (!uid) return 'no user to notify';
      await notify(ws, uid, fill(String(action.message || `Automation: ${rule.name}`), ctx), String(action.link || '/tasks'));
      return 'notification created';
    }
    case 'create_outreach_draft': {
      const leadId = String(ctx.lead_id || '');
      if (!leadId) return 'no lead';
      const contacts = await listContactsByLead(ws, leadId);
      await createOutreach(ws, {
        lead_id: leadId,
        contact_id: contacts[0]?.id ?? null,
        channel: String(action.channel || 'email'), template_id: (action.template_id as string) ?? null,
        subject: fill(String(action.subject || `Quick idea for the team`), ctx),
        draft: fill(String(action.body || 'Draft created by automation — review and approve before sending.'), ctx),
        approval_status: 'pending_approval', sent_at: null, reply_status: 'none',
        do_not_contact_blocked: false, created_by: actor?.user.id ?? null,
      });
      return 'outreach draft created (requires human approval)';
    }
    case 'update_deal_stage': {
      const dealId = String(ctx.deal_id || '');
      const stage = String(action.stage || '');
      if (!dealId || !stage) return 'missing deal/stage';
      await updateDeal(ws, dealId, { stage, updated_at: nowIso() });
      await createActivity(ws, {
        lead_id: (ctx.lead_id as string) ?? null, deal_id: dealId,
        user_id: null, type: 'stage_change', channel: 'system',
        summary: `Automation "${rule.name}" moved deal to ${stage}`, outcome: null,
      });
      return `deal moved to ${stage}`;
    }
    case 'create_onboarding_checklist': {
      const leadId = String(ctx.lead_id || '');
      const dealId = (ctx.deal_id as string) ?? null;
      if (!leadId) return 'no lead';
      const clientName = String(ctx.company_name || 'New client');
      const clientId = await createClient(ws, {
        lead_id: leadId, deal_id: dealId,
        name: clientName, services: String(ctx.service || ''), scope: '',
        promised_deadline: null, retainer_amount: Number(ctx.amount || 0),
        currency: String(ctx.currency || 'GBP'), billing_cycle: 'none',
        status: 'onboarding', onboarded_at: null,
      });
      for (const [i, title] of ONBOARDING_CHECKLIST.entries()) {
        await createOnboarding(ws, {
          client_id: clientId, title,
          status: 'open', due_at: new Date(Date.now() + (i + 1) * 2 * 86400000).toISOString(),
          assigned_to: (ctx.owner_id as string) ?? null,
        });
      }
      return `client ${clientName} created with onboarding checklist`;
    }
    case 'create_followup_task': {
      await createTask(ws, {
        title: fill(String(action.title || 'Follow up'), ctx),
        description: fill(String(action.description || `Follow-up generated by "${rule.name}"`), ctx),
        lead_id: (ctx.lead_id as string) ?? null,
        assigned_to: (ctx.owner_id as string) ?? actor?.user.id ?? null,
        due_at: new Date(Date.now() + 86400000).toISOString(),
        status: 'open', priority: 'high', source: 'automation',
      });
      return 'follow-up task created';
    }
    default:
      return `unknown action ${action.type}`;
  }
}

function fill(text: string, ctx: Record<string, unknown>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => String(ctx[k] ?? ''));
}

/**
 * Fire a trigger event. Idempotent per (rule, record, trigger) so duplicate
 * jobs are prevented even if an event is delivered twice.
 */
export async function fireEvent(
  trigger: string,
  ctx: Record<string, unknown>,
  actor: SessionContext | null = null,
): Promise<void> {
  const wsId = String(ctx.workspace_id || actor?.workspace?.id || '');
  if (!wsId) return;
  const rules = (await listActiveAutomationRules(wsId)).filter((r) => r.trigger === trigger);
  for (const rule of rules) {
    const recordId = String(ctx.record_id || ctx.lead_id || ctx.deal_id || '');
    // dedupe discriminator lets the same rule fire once per state (e.g. outreach sent vs no-reply sweep)
    const idempotencyKey = sha(rule.id, recordId, trigger, String(ctx.dedupe || ''));
    const existing = await automationRunByKey(wsId, idempotencyKey);
    if (existing) continue;
    const ruleForMatch: AutomationRule = {
      ...rule,
      conditions_json: JSON.stringify(jsonList(rule.conditions_json)),
      actions_json: JSON.stringify(jsonList(rule.actions_json)),
    };
    if (!conditionsMet(ruleForMatch, ctx)) {
      await createAutomationRun(wsId, {
        rule_id: rule.id, record_id: recordId,
        record_type: trigger, status: 'skipped', attempts: 1, idempotency_key: idempotencyKey,
        result_summary: 'conditions not met', started_at: nowIso(), completed_at: nowIso(), error_log: null,
      });
      continue;
    }
    await executeRule(ruleForMatch, ctx, actor, idempotencyKey, recordId, trigger);
  }
}

async function executeRule(
  rule: AutomationRule, ctx: Record<string, unknown>, actor: SessionContext | null,
  idempotencyKey: string, recordId: string, trigger: string,
): Promise<void> {
  const started = nowIso();
  let attempts = 0;
  let lastError: string | null = null;
  while (attempts < MAX_ATTEMPTS) {
    attempts++;
    try {
      const out: string[] = [];
      const actions = jsonList(rule.actions_json) as Action[];
      for (const a of actions) out.push(await runAction(rule, a, ctx, actor));
      await createAutomationRun(rule.workspace_id, {
        rule_id: rule.id, record_id: recordId,
        record_type: trigger, status: 'success', attempts, idempotency_key: idempotencyKey,
        result_summary: out.join('; '), started_at: started, completed_at: nowIso(), error_log: null,
      });
      return;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  await createAutomationRun(rule.workspace_id, {
    rule_id: rule.id, record_id: recordId,
    record_type: trigger, status: 'failed', attempts, idempotency_key: idempotencyKey,
    result_summary: null, started_at: started, completed_at: nowIso(),
    error_log: `Failed after ${attempts} attempts: ${lastError}`,
  });
}

function sha(...parts: string[]): string {
  // Stable idempotency key.
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40);
}

/**
 * Time-based sweeps (invoice_due, outreach no-reply). Safe to call on dashboard
 * loads; runs at most once per record per rule thanks to idempotency keys.
 */
export async function sweepDue(workspaceId: string): Promise<void> {
  const now = nowIso();
  // invoice_due: unpaid invoices at/past due date
  const { supabase } = await import('./supabase');
  const { data: invoices } = await supabase()
    .from('invoices')
    .select('id, due_date, client_id')
    .eq('workspace_id', workspaceId)
    .in('status', ['unpaid', 'overdue'])
    .not('due_date', 'is', null)
    .lte('due_date', now.slice(0, 10));
  for (const inv of invoices ?? []) {
    await updateInvoice(workspaceId, inv.id, { status: 'overdue', updated_at: now });
    await fireEvent('invoice_due', {
      workspace_id: workspaceId, record_id: inv.id, invoice_id: inv.id,
      client_id: inv.client_id, due_date: inv.due_date,
    });
  }
  // outreach_logged with no reply after N days (default 4)
  const msgs = (await listSentWithoutReply(workspaceId)).filter(
    (m) => m.sent_at && new Date(m.sent_at) <= new Date(Date.now() - 4 * 86400000),
  );
  for (const m of msgs) {
    await fireEvent('outreach_logged', {
      workspace_id: workspaceId, record_id: m.id, lead_id: m.lead_id,
      owner_id: m.owner_id, company_name: m.company_name, sent_at: m.sent_at,
      no_reply: 'yes', dedupe: 'no_reply',
    });
  }
}
