import type { RouteDef } from '../router';
import { ApiError, auditLog, ok } from '../api';
import { get, insert, newId, nowIso, run } from '../db';
import { fireEvent } from '../automation';
import type { Deal, Lead } from '../types';
import { ONBOARDING_CHECKLIST as CHECKLIST } from '../types';

function leadInfo(ws: string, leadId: string): Record<string, unknown> {
  const l = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', leadId, ws);
  if (!l) throw new ApiError('Lead not found', 404);
  return {
    workspace_id: ws, lead_id: l.id, owner_id: l.owner_id,
    company_name: l.company_name, website: l.website, industry: l.industry, status: l.status,
  };
}

export const salesRoutes: RouteDef[] = [
  // ---------- Deals ----------
  {
    method: 'POST', path: '/api/deals', perm: 'deals:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const leadId = String(body.lead_id || '');
      const info = leadInfo(ws, leadId);
      const id = newId('del');
      const now = nowIso();
      const stage = String(body.stage || 'New Prospect');
      insert('deals', {
        id, workspace_id: ws, lead_id: leadId,
        title: String(body.title || `${body.service || 'Deal'} - ${info.company_name}`),
        service: body.service ? String(body.service) : null,
        amount: Number(body.amount || 0), currency: String(body.currency || 'GBP'),
        stage, probability: Number(body.probability ?? 10),
        expected_close_date: body.expected_close_date ? String(body.expected_close_date) : null,
        owner_id: body.owner_id ? String(body.owner_id) : (info.owner_id as string) ?? ctx.user.id,
        loss_reason: null, created_at: now, updated_at: now,
      });
      insert('activities', {
        id: newId('act'), workspace_id: ws, lead_id: leadId, deal_id: id, user_id: ctx.user.id,
        type: 'stage_change', channel: 'system', summary: `Deal created: "${body.title}" at ${stage}`, outcome: null, timestamp: now,
      });
      auditLog(ws, ctx.user.id, 'create', 'deal', id, { lead_id: leadId, stage });
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/deals/:id', perm: 'deals:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const d = get<Deal>('SELECT * FROM deals WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!d) throw new ApiError('Deal not found', 404);
      const now = nowIso();
      const stage = body.stage !== undefined ? String(body.stage) : d.stage;
      const amount = body.amount !== undefined ? Number(body.amount) : d.amount;
      const currency = body.currency !== undefined ? String(body.currency) : d.currency;
      const title = body.title !== undefined ? String(body.title) : d.title;
      const service = body.service !== undefined ? (body.service ? String(body.service) : null) : d.service;
      const probability = body.probability !== undefined ? Number(body.probability) : d.probability;
      const closeDate = body.expected_close_date !== undefined
        ? (body.expected_close_date ? String(body.expected_close_date) : null) : d.expected_close_date;
      const ownerId = body.owner_id !== undefined ? (body.owner_id ? String(body.owner_id) : null) : d.owner_id;
      const lossReason = body.loss_reason !== undefined ? (body.loss_reason ? String(body.loss_reason) : null) : d.loss_reason;

      run(
        `UPDATE deals SET title=?, service=?, amount=?, currency=?, stage=?, probability=?,
         expected_close_date=?, owner_id=?, loss_reason=?, updated_at=? WHERE id=? AND workspace_id=?`,
        title, service, amount, currency, stage, probability, closeDate, ownerId, lossReason, now, params.id, ws,
      );

      const info = leadInfo(ws, d.lead_id);
      if (stage !== d.stage) {
        insert('activities', {
          id: newId('act'), workspace_id: ws, lead_id: d.lead_id, deal_id: params.id, user_id: ctx.user.id,
          type: 'stage_change', channel: 'system',
          summary: `Deal "${title}" moved: ${d.stage} → ${stage}`, outcome: stage, timestamp: now,
        });
        if (stage === 'Won') {
          fireEvent('deal_won', {
            ...info, record_id: params.id, deal_id: params.id,
            service, amount, currency,
          }, ctx);
        }
      }
      auditLog(ws, ctx.user.id, 'update', 'deal', params.id, { fields: Object.keys(body) });
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/deals/:id', perm: 'deals:write',
    handler: ({ ctx, params }) => {
      run('DELETE FROM deals WHERE id = ? AND workspace_id = ?', params.id, ctx.workspace!.id);
      auditLog(ctx.workspace!.id, ctx.user.id, 'delete', 'deal', params.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Tasks ----------
  {
    method: 'POST', path: '/api/tasks', perm: 'tasks:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const id = newId('tsk');
      insert('tasks', {
        id, workspace_id: ws,
        title: String(body.title || 'Untitled task'),
        description: body.description ? String(body.description) : null,
        lead_id: body.lead_id ? String(body.lead_id) : null,
        assigned_to: body.assigned_to ? String(body.assigned_to) : ctx.user.id,
        due_at: body.due_at ? String(body.due_at) : null,
        status: 'open', priority: String(body.priority || 'medium'), source: 'manual',
        created_at: nowIso(), updated_at: nowIso(),
      });
      auditLog(ws, ctx.user.id, 'create', 'task', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/tasks/:id', perm: 'tasks:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const t = get('SELECT * FROM tasks WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!t) throw new ApiError('Task not found', 404);
      const sets: string[] = [];
      const vals: unknown[] = [];
      for (const f of ['title', 'description', 'due_at', 'status', 'priority', 'assigned_to'] as const) {
        if (body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(body[f] ? String(body[f]) : null); }
      }
      if (!sets.length) return ok({ id: params.id, unchanged: true });
      sets.push('updated_at = ?'); vals.push(nowIso());
      run(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ? AND workspace_id = ?`, ...vals, params.id, ws);
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/tasks/:id', perm: 'tasks:write',
    handler: ({ ctx, params }) => {
      run('DELETE FROM tasks WHERE id = ? AND workspace_id = ?', params.id, ctx.workspace!.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Meetings ----------
  {
    method: 'POST', path: '/api/meetings', perm: 'meetings:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const leadId = String(body.lead_id || '');
      const info = leadId ? leadInfo(ws, leadId) : { workspace_id: ws, lead_id: null, owner_id: ctx.user.id, company_name: '' };
      const id = newId('mtg');
      const status = String(body.booking_status || 'scheduled');
      insert('meetings', {
        id, workspace_id: ws, lead_id: leadId || null, deal_id: body.deal_id ? String(body.deal_id) : null,
        title: String(body.title || 'Meeting'),
        start_at: String(body.start_at || nowIso()), end_at: body.end_at ? String(body.end_at) : null,
        timezone: String(body.timezone || ctx.workspace!.timezone),
        attendee: body.attendee ? String(body.attendee) : null,
        meeting_link: body.meeting_link ? String(body.meeting_link) : null,
        booking_link: body.booking_link ? String(body.booking_link) : null,
        notes: body.notes ? String(body.notes) : null,
        outcome: null, booking_status: status, created_at: nowIso(), updated_at: nowIso(),
      });
      if (status === 'confirmed') {
        fireEvent('meeting_booked', { ...info, record_id: id, meeting_id: id }, ctx);
      }
      auditLog(ws, ctx.user.id, 'create', 'meeting', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/meetings/:id', perm: 'meetings:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const m = get<{ id: string; lead_id: string | null; booking_status: string }>(
        'SELECT * FROM meetings WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!m) throw new ApiError('Meeting not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['title', 'start_at', 'end_at', 'timezone', 'attendee', 'meeting_link', 'booking_link', 'notes', 'outcome', 'booking_status']) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE meetings SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=? AND workspace_id=?`,
          ...keys.map((k) => fields[k]), nowIso(), params.id, ws);
      }
      const newStatus = String(fields.booking_status ?? m.booking_status);
      if (newStatus === 'confirmed' && m.booking_status !== 'confirmed') {
        const info = m.lead_id ? leadInfo(ws, m.lead_id) : { workspace_id: ws, lead_id: null, owner_id: ctx.user.id, company_name: '' };
        fireEvent('meeting_booked', { ...info, record_id: params.id, meeting_id: params.id }, ctx);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/meetings/:id', perm: 'meetings:write',
    handler: ({ ctx, params }) => {
      run('DELETE FROM meetings WHERE id = ? AND workspace_id = ?', params.id, ctx.workspace!.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Proposals ----------
  {
    method: 'POST', path: '/api/proposals', perm: 'proposals:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const dealId = String(body.deal_id || '');
      const deal = get<Deal>('SELECT * FROM deals WHERE id = ? AND workspace_id = ?', dealId, ws);
      if (!deal) throw new ApiError('Deal not found', 404);
      const id = newId('prp');
      const status = String(body.status || 'draft');
      insert('proposals', {
        id, workspace_id: ws, deal_id: dealId, lead_id: deal.lead_id,
        version: Number(body.version || 1), amount: Number(body.amount ?? deal.amount),
        currency: String(body.currency || deal.currency), status,
        file_url: body.file_url ? String(body.file_url) : null,
        sent_at: status === 'sent' ? nowIso() : null,
        valid_until: body.valid_until ? String(body.valid_until) : null,
        created_at: nowIso(), updated_at: nowIso(),
      });
      if (status === 'sent') {
        const info = leadInfo(ws, deal.lead_id);
        fireEvent('proposal_sent', { ...info, record_id: id, proposal_id: id, deal_id: dealId }, ctx);
      }
      auditLog(ws, ctx.user.id, 'create', 'proposal', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/proposals/:id', perm: 'proposals:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const p = get<{ id: string; deal_id: string; lead_id: string | null; status: string }>(
        'SELECT * FROM proposals WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!p) throw new ApiError('Proposal not found', 404);
      const status = body.status !== undefined ? String(body.status) : p.status;
      const sets: string[] = [];
      const vals: unknown[] = [];
      for (const f of ['amount', 'currency', 'file_url', 'valid_until', 'version'] as const) {
        if (body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(body[f] === null ? null : typeof body[f] === 'number' ? body[f] : String(body[f])); }
      }
      sets.push('status = ?'); vals.push(status);
      if (status === 'sent' && p.status !== 'sent') { sets.push('sent_at = ?'); vals.push(nowIso()); }
      sets.push('updated_at = ?'); vals.push(nowIso());
      run(`UPDATE proposals SET ${sets.join(', ')} WHERE id = ? AND workspace_id = ?`, ...vals, params.id, ws);
      if (status === 'sent' && p.status !== 'sent') {
        const deal = get<Deal>('SELECT * FROM deals WHERE id = ? AND workspace_id = ?', p.deal_id, ws);
        if (deal) {
          const info = leadInfo(ws, deal.lead_id);
          fireEvent('proposal_sent', { ...info, record_id: params.id, proposal_id: params.id, deal_id: p.deal_id }, ctx);
        }
      }
      return ok({ id: params.id });
    },
  },

  // ---------- Clients & onboarding ----------
  {
    method: 'POST', path: '/api/clients', perm: 'clients:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const id = newId('cli');
      insert('clients', {
        id, workspace_id: ws,
        lead_id: body.lead_id ? String(body.lead_id) : null,
        deal_id: body.deal_id ? String(body.deal_id) : null,
        name: String(body.name || 'New client'),
        services: String(body.services || ''), scope: String(body.scope || ''),
        promised_deadline: body.promised_deadline ? String(body.promised_deadline) : null,
        retainer_amount: Number(body.retainer_amount || 0),
        currency: String(body.currency || 'GBP'),
        billing_cycle: String(body.billing_cycle || 'none'),
        status: 'onboarding', onboarded_at: null, created_at: nowIso(), updated_at: nowIso(),
      });
      if (body.with_checklist !== false) {
        CHECKLIST.forEach((title, i) => {
          insert('onboarding_items', {
            id: newId('onb'), workspace_id: ws, client_id: id, title, status: 'open',
            due_at: new Date(Date.now() + (i + 1) * 2 * 86400000).toISOString(),
            assigned_to: ctx.user.id, created_at: nowIso(), updated_at: nowIso(),
          });
        });
      }
      auditLog(ws, ctx.user.id, 'create', 'client', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/clients/:id', perm: 'clients:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const c = get('SELECT * FROM clients WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!c) throw new ApiError('Client not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['name', 'services', 'scope', 'promised_deadline', 'currency', 'billing_cycle', 'status']) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      if (body.retainer_amount !== undefined) fields.retainer_amount = Number(body.retainer_amount || 0);
      if (body.status === 'active') fields.onboarded_at = nowIso();
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE clients SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=? AND workspace_id=?`,
          ...keys.map((k) => fields[k]), nowIso(), params.id, ws);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'PATCH', path: '/api/onboarding/:id', perm: 'clients:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const item = get('SELECT * FROM onboarding_items WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!item) throw new ApiError('Onboarding item not found', 404);
      const status = String(body.status || 'open');
      run('UPDATE onboarding_items SET status = ?, updated_at = ? WHERE id = ? AND workspace_id = ?',
        status, nowIso(), params.id, ws);
      return ok({ id: params.id, status });
    },
  },

  // ---------- Invoices ----------
  {
    method: 'POST', path: '/api/invoices', perm: 'finance:manage',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const clientId = String(body.client_id || '');
      if (!get('SELECT id FROM clients WHERE id = ? AND workspace_id = ?', clientId, ws)) throw new ApiError('Client not found', 404);
      const id = newId('inv');
      const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM invoices WHERE workspace_id = ?', ws);
      insert('invoices', {
        id, workspace_id: ws, client_id: clientId,
        invoice_number: String(body.invoice_number || `INV-${new Date().getFullYear()}-${String((count?.n ?? 0) + 54).padStart(3, '0')}`),
        amount: Number(body.amount || 0), currency: String(body.currency || 'GBP'),
        issue_date: body.issue_date ? String(body.issue_date) : nowIso().slice(0, 10),
        due_date: body.due_date ? String(body.due_date) : null,
        status: 'unpaid', paid_at: null, payment_reference: null,
        notes: body.notes ? String(body.notes) : null,
        is_recurring_retainer: body.is_recurring_retainer ? 1 : 0,
        created_at: nowIso(), updated_at: nowIso(),
      });
      auditLog(ws, ctx.user.id, 'create', 'invoice', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/invoices/:id', perm: 'finance:manage',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const inv = get<{ id: string; status: string }>('SELECT * FROM invoices WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!inv) throw new ApiError('Invoice not found', 404);
      const status = body.status !== undefined ? String(body.status) : inv.status;
      const sets = ['status = ?', 'updated_at = ?'];
      const vals: unknown[] = [status, nowIso()];
      for (const f of ['amount', 'currency', 'due_date', 'issue_date', 'payment_reference', 'notes', 'invoice_number'] as const) {
        if (body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(body[f] === null ? null : typeof body[f] === 'number' ? body[f] : String(body[f])); }
      }
      if (status === 'paid') {
        sets.push('paid_at = ?');
        vals.push(body.paid_at ? String(body.paid_at) : nowIso());
      }
      run(`UPDATE invoices SET ${sets.join(', ')} WHERE id = ? AND workspace_id = ?`, ...vals, params.id, ws);
      auditLog(ws, ctx.user.id, 'update', 'invoice', params.id, { status });
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/invoices/:id', perm: 'finance:manage',
    handler: ({ ctx, params }) => {
      run('DELETE FROM invoices WHERE id = ? AND workspace_id = ?', params.id, ctx.workspace!.id);
      return ok({ deleted: true });
    },
  },
];
