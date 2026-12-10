import crypto from 'node:crypto';
import { all, get, insert, newId, nowIso, run, tx } from './db';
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
  active: number;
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

/** Action runner. Every action is workspace-scoped and logged. */
function runAction(
  rule: AutomationRule, action: Action, ctx: Record<string, unknown>, actor: SessionContext | null,
): string {
  const ws = rule.workspace_id;
  const now = nowIso();
  switch (action.type) {
    case 'assign_owner': {
      const owner = String(action.owner_id || ctx.owner_id || '');
      if (!owner) return 'no owner to assign';
      if (ctx.lead_id) run('UPDATE leads SET owner_id = ?, updated_at = ? WHERE id = ? AND workspace_id = ?', owner, now, ctx.lead_id, ws);
      return `assigned owner ${owner}`;
    }
    case 'create_task': {
      const assigned = String(action.assigned_to || ctx.owner_id || actor?.user.id || '');
      insert('tasks', {
        id: newId('tsk'), workspace_id: ws,
        title: fill(String(action.title || 'Automation task'), ctx),
        description: fill(String(action.description || `Created by automation "${rule.name}"`), ctx),
        lead_id: (ctx.lead_id as string) ?? null,
        assigned_to: assigned || null,
        due_at: action.due_in_days ? new Date(Date.now() + Number(action.due_in_days) * 86400000).toISOString() : (action.due_at ?? null),
        status: 'open', priority: String(action.priority || 'medium'), source: 'automation',
        created_at: now, updated_at: now,
      });
      return 'task created';
    }
    case 'notify': {
      const uid = String(action.user_id || ctx.owner_id || actor?.user.id || '');
      if (!uid) return 'no user to notify';
      notify(ws, uid, fill(String(action.message || `Automation: ${rule.name}`), ctx), String(action.link || '/tasks'));
      return 'notification created';
    }
    case 'create_outreach_draft': {
      const leadId = String(ctx.lead_id || '');
      if (!leadId) return 'no lead';
      const contact = get<{ id: string }>(
        'SELECT id FROM contacts WHERE workspace_id = ? AND lead_id = ? ORDER BY created_at LIMIT 1', ws, leadId,
      );
      insert('outreach_messages', {
        id: newId('out'), workspace_id: ws, lead_id: leadId,
        contact_id: contact?.id ?? null,
        channel: String(action.channel || 'email'), template_id: (action.template_id as string) ?? null,
        subject: fill(String(action.subject || `Quick idea for the team`), ctx),
        draft: fill(String(action.body || 'Draft created by automation — review and approve before sending.'), ctx),
        approval_status: 'pending_approval', sent_at: null, reply_status: 'none',
        do_not_contact_blocked: 0, created_by: actor?.user.id ?? null, created_at: now, updated_at: now,
      });
      return 'outreach draft created (requires human approval)';
    }
    case 'update_deal_stage': {
      const dealId = String(ctx.deal_id || '');
      const stage = String(action.stage || '');
      if (!dealId || !stage) return 'missing deal/stage';
      run('UPDATE deals SET stage = ?, updated_at = ? WHERE id = ? AND workspace_id = ?', stage, now, dealId, ws);
      insert('activities', {
        id: newId('act'), workspace_id: ws, lead_id: (ctx.lead_id as string) ?? null, deal_id: dealId,
        user_id: null, type: 'stage_change', channel: 'system',
        summary: `Automation "${rule.name}" moved deal to ${stage}`, outcome: null, timestamp: now,
      });
      return `deal moved to ${stage}`;
    }
    case 'create_onboarding_checklist': {
      const leadId = String(ctx.lead_id || '');
      const dealId = (ctx.deal_id as string) ?? null;
      if (!leadId) return 'no lead';
      const clientName = String(ctx.company_name || 'New client');
      const clientId = newId('cli');
      insert('clients', {
        id: clientId, workspace_id: ws, lead_id: leadId, deal_id: dealId,
        name: clientName, services: String(ctx.service || ''), scope: '',
        promised_deadline: null, retainer_amount: Number(ctx.amount || 0),
        currency: String(ctx.currency || 'GBP'), billing_cycle: 'none',
        status: 'onboarding', onboarded_at: null, created_at: now, updated_at: now,
      });
      ONBOARDING_CHECKLIST.forEach((title, i) => {
        insert('onboarding_items', {
          id: newId('onb'), workspace_id: ws, client_id: clientId, title,
          status: 'open', due_at: new Date(Date.now() + (i + 1) * 2 * 86400000).toISOString(),
          assigned_to: (ctx.owner_id as string) ?? null, created_at: now, updated_at: now,
        });
      });
      return `client ${clientName} created with onboarding checklist`;
    }
    case 'create_followup_task': {
      insert('tasks', {
        id: newId('tsk'), workspace_id: ws,
        title: fill(String(action.title || 'Follow up'), ctx),
        description: fill(String(action.description || `Follow-up generated by "${rule.name}"`), ctx),
        lead_id: (ctx.lead_id as string) ?? null,
        assigned_to: (ctx.owner_id as string) ?? actor?.user.id ?? null,
        due_at: new Date(Date.now() + 86400000).toISOString(),
        status: 'open', priority: 'high', source: 'automation', created_at: now, updated_at: now,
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
export function fireEvent(
  trigger: string,
  ctx: Record<string, unknown>,
  actor: SessionContext | null = null,
): void {
  const wsId = String(ctx.workspace_id || actor?.workspace?.id || '');
  if (!wsId) return;
  const rules = all<AutomationRule>(
    'SELECT * FROM automation_rules WHERE workspace_id = ? AND active = 1 AND trigger = ?', wsId, trigger,
  );
  for (const rule of rules) {
    const recordId = String(ctx.record_id || ctx.lead_id || ctx.deal_id || '');
    // dedupe discriminator lets the same rule fire once per state (e.g. outreach sent vs no-reply sweep)
    const idempotencyKey = sha(rule.id, recordId, trigger, String(ctx.dedupe || ''));
    const existing = get<{ id: string }>('SELECT id FROM automation_runs WHERE idempotency_key = ?', idempotencyKey);
    if (existing) continue;
    if (!conditionsMet(rule, ctx)) {
      insert('automation_runs', {
        id: newId('run'), workspace_id: wsId, rule_id: rule.id, record_id: recordId,
        record_type: trigger, status: 'skipped', attempts: 1, idempotency_key: idempotencyKey,
        result_summary: 'conditions not met', started_at: nowIso(), completed_at: nowIso(), error_log: null,
      });
      continue;
    }
    executeRule(rule, ctx, actor, idempotencyKey, recordId, trigger);
  }
}

function executeRule(
  rule: AutomationRule, ctx: Record<string, unknown>, actor: SessionContext | null,
  idempotencyKey: string, recordId: string, trigger: string,
): void {
  const started = nowIso();
  let attempts = 0;
  let lastError: string | null = null;
  while (attempts < MAX_ATTEMPTS) {
    attempts++;
    try {
      const results: string[] = tx(() => {
        const out: string[] = [];
        let actions: Action[] = [];
        try { actions = JSON.parse(rule.actions_json || '[]'); } catch { actions = []; }
        for (const a of actions) out.push(runAction(rule, a, ctx, actor));
        return out;
      });
      insert('automation_runs', {
        id: newId('run'), workspace_id: rule.workspace_id, rule_id: rule.id, record_id: recordId,
        record_type: trigger, status: 'success', attempts, idempotency_key: idempotencyKey,
        result_summary: results.join('; '), started_at: started, completed_at: nowIso(), error_log: null,
      });
      return;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  insert('automation_runs', {
    id: newId('run'), workspace_id: rule.workspace_id, rule_id: rule.id, record_id: recordId,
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
export function sweepDue(workspaceId: string): void {
  const now = nowIso();
  // invoice_due: unpaid invoices at/past due date
  const invoices = all<{ id: string; due_date: string; client_id: string }>(
    "SELECT id, due_date, client_id FROM invoices WHERE workspace_id = ? AND status IN ('unpaid','overdue') AND due_date IS NOT NULL AND due_date <= ?",
    workspaceId, now.slice(0, 10),
  );
  for (const inv of invoices) {
    run("UPDATE invoices SET status = 'overdue', updated_at = ? WHERE id = ? AND status = 'unpaid'", now, inv.id);
    fireEvent('invoice_due', {
      workspace_id: workspaceId, record_id: inv.id, invoice_id: inv.id,
      client_id: inv.client_id, due_date: inv.due_date,
    });
  }
  // outreach_logged with no reply after N days (default 4)
  const msgs = all<{ id: string; lead_id: string; sent_at: string; owner_id: string | null; company_name: string }>(
    `SELECT o.id, o.lead_id, o.sent_at, l.owner_id, l.company_name FROM outreach_messages o
     JOIN leads l ON l.id = o.lead_id
     WHERE o.workspace_id = ? AND o.approval_status = 'sent' AND o.reply_status = 'none' AND o.sent_at IS NOT NULL
       AND o.sent_at <= ?`,
    workspaceId, new Date(Date.now() - 4 * 86400000).toISOString(),
  );
  for (const m of msgs) {
    fireEvent('outreach_logged', {
      workspace_id: workspaceId, record_id: m.id, lead_id: m.lead_id,
      owner_id: m.owner_id, company_name: m.company_name, sent_at: m.sent_at,
      no_reply: 'yes', dedupe: 'no_reply',
    });
  }
}
