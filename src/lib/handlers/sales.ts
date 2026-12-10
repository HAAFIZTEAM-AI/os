import type { RouteDef } from '../router';
import { ApiError, auditLog, ok } from '../api';
import {
  countInvoices, createActivity, createClient, createDeal, createInvoice, createMeeting,
  createOnboarding, createProposal, deleteDeal, deleteInvoice, deleteMeeting, deleteTask,
  createTask, getClient, getDeal, getInvoice, getLead, getMeeting, getProposal, listOnboarding, nowIso,
  updateClient, updateDeal, updateInvoice, updateMeeting, updateOnboarding, updateProposal, updateTask,
} from '../data';
import { fireEvent } from '../automation';
import type { Deal, Lead } from '../types';
import { ONBOARDING_CHECKLIST as CHECKLIST } from '../types';

async function leadInfo(ws: string, leadId: string): Promise<Record<string, unknown>> {
  const l = await getLead(ws, leadId);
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
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const leadId = String(body.lead_id || '');
      const info = await leadInfo(ws, leadId);
      const stage = String(body.stage || 'New Prospect');
      const id = await createDeal(ws, {
        lead_id: leadId,
        title: String(body.title || `${body.service || 'Deal'} - ${info.company_name}`),
        service: body.service ? String(body.service) : null,
        amount: Number(body.amount || 0), currency: String(body.currency || 'GBP'),
        stage, probability: Number(body.probability ?? 10),
        expected_close_date: body.expected_close_date ? String(body.expected_close_date) : null,
        owner_id: body.owner_id ? String(body.owner_id) : (info.owner_id as string) ?? ctx.user.id,
        loss_reason: null,
      });
      await createActivity(ws, {
        lead_id: leadId, deal_id: id, user_id: ctx.user.id,
        type: 'stage_change', channel: 'system', summary: `Deal created: "${body.title}" at ${stage}`, outcome: null,
      });
      await auditLog(ws, ctx.user.id, 'create', 'deal', id, { lead_id: leadId, stage });
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/deals/:id', perm: 'deals:write',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const d = await getDeal(ws, params.id);
      if (!d) throw new ApiError('Deal not found', 404);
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

      await updateDeal(ws, params.id, {
        title, service, amount, currency, stage, probability,
        expected_close_date: closeDate, owner_id: ownerId, loss_reason: lossReason, updated_at: nowIso(),
      });

      const info = await leadInfo(ws, d.lead_id);
      if (stage !== d.stage) {
        await createActivity(ws, {
          lead_id: d.lead_id, deal_id: params.id, user_id: ctx.user.id,
          type: 'stage_change', channel: 'system',
          summary: `Deal "${title}" moved: ${d.stage} → ${stage}`, outcome: stage,
        });
        if (stage === 'Won') {
          await fireEvent('deal_won', {
            ...info, record_id: params.id, deal_id: params.id,
            service, amount, currency,
          }, ctx);
        }
      }
      await auditLog(ws, ctx.user.id, 'update', 'deal', params.id, { fields: Object.keys(body) });
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/deals/:id', perm: 'deals:write',
    handler: async ({ ctx, params }) => {
      await deleteDeal(ctx.workspace!.id, params.id);
      await auditLog(ctx.workspace!.id, ctx.user.id, 'delete', 'deal', params.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Tasks ----------
  {
    method: 'POST', path: '/api/tasks', perm: 'tasks:write',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const id = await createTask(ws, {
        title: String(body.title || 'Untitled task'),
        description: body.description ? String(body.description) : null,
        lead_id: body.lead_id ? String(body.lead_id) : null,
        assigned_to: body.assigned_to ? String(body.assigned_to) : ctx.user.id,
        due_at: body.due_at ? String(body.due_at) : null,
        status: 'open', priority: String(body.priority || 'medium'), source: 'manual',
      });
      await auditLog(ws, ctx.user.id, 'create', 'task', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/tasks/:id', perm: 'tasks:write',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const fields: Record<string, unknown> = {};
      for (const f of ['title', 'description', 'due_at', 'status', 'priority', 'assigned_to'] as const) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      if (!Object.keys(fields).length) return ok({ id: params.id, unchanged: true });
      const n = await updateTask(ws, params.id, { ...fields, updated_at: nowIso() } as never);
      if (!n) throw new ApiError('Task not found', 404);
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/tasks/:id', perm: 'tasks:write',
    handler: async ({ ctx, params }) => {
      await deleteTask(ctx.workspace!.id, params.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Meetings ----------
  {
    method: 'POST', path: '/api/meetings', perm: 'meetings:write',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const leadId = String(body.lead_id || '');
      const info = leadId ? await leadInfo(ws, leadId) : { workspace_id: ws, lead_id: null, owner_id: ctx.user.id, company_name: '' };
      const status = String(body.booking_status || 'scheduled');
      const id = await createMeeting(ws, {
        lead_id: leadId || null, deal_id: body.deal_id ? String(body.deal_id) : null,
        title: String(body.title || 'Meeting'),
        start_at: String(body.start_at || nowIso()), end_at: body.end_at ? String(body.end_at) : null,
        timezone: String(body.timezone || ctx.workspace!.timezone),
        attendee: body.attendee ? String(body.attendee) : null,
        meeting_link: body.meeting_link ? String(body.meeting_link) : null,
        booking_link: body.booking_link ? String(body.booking_link) : null,
        notes: body.notes ? String(body.notes) : null,
        outcome: null, booking_status: status,
      });
      if (status === 'confirmed') {
        await fireEvent('meeting_booked', { ...info, record_id: id, meeting_id: id }, ctx);
      }
      await auditLog(ws, ctx.user.id, 'create', 'meeting', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/meetings/:id', perm: 'meetings:write',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const fields: Record<string, unknown> = {};
      for (const f of ['title', 'start_at', 'end_at', 'timezone', 'attendee', 'meeting_link', 'booking_link', 'notes', 'outcome', 'booking_status']) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      const before = await getMeeting(ws, params.id);
      if (!before) throw new ApiError('Meeting not found', 404);
      const n = await updateMeeting(ws, params.id, { ...fields, updated_at: nowIso() } as never);
      void n;
      const newStatus = String(fields.booking_status ?? before.booking_status);
      if (newStatus === 'confirmed' && before.booking_status !== 'confirmed') {
        const info = before.lead_id ? await leadInfo(ws, before.lead_id) : { workspace_id: ws, lead_id: null, owner_id: ctx.user.id, company_name: '' };
        await fireEvent('meeting_booked', { ...info, record_id: params.id, meeting_id: params.id }, ctx);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/meetings/:id', perm: 'meetings:write',
    handler: async ({ ctx, params }) => {
      await deleteMeeting(ctx.workspace!.id, params.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Proposals ----------
  {
    method: 'POST', path: '/api/proposals', perm: 'proposals:write',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const dealId = String(body.deal_id || '');
      const deal = await getDeal(ws, dealId);
      if (!deal) throw new ApiError('Deal not found', 404);
      const status = String(body.status || 'draft');
      const id = await createProposal(ws, {
        deal_id: dealId, lead_id: deal.lead_id,
        version: Number(body.version || 1), amount: Number(body.amount ?? deal.amount),
        currency: String(body.currency || deal.currency), status,
        file_url: body.file_url ? String(body.file_url) : null,
        sent_at: status === 'sent' ? nowIso() : null,
        valid_until: body.valid_until ? String(body.valid_until) : null,
      });
      if (status === 'sent') {
        const info = await leadInfo(ws, deal.lead_id);
        await fireEvent('proposal_sent', { ...info, record_id: id, proposal_id: id, deal_id: dealId }, ctx);
      }
      await auditLog(ws, ctx.user.id, 'create', 'proposal', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/proposals/:id', perm: 'proposals:write',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const p = await getProposal(ws, params.id);
      if (!p) throw new ApiError('Proposal not found', 404);
      const status = body.status !== undefined ? String(body.status) : p.status;
      const fields: Record<string, unknown> = { status, updated_at: nowIso() };
      for (const f of ['amount', 'currency', 'file_url', 'valid_until', 'version'] as const) {
        if (body[f] !== undefined) fields[f] = body[f] === null ? null : body[f];
      }
      if (status === 'sent' && p.status !== 'sent') fields.sent_at = nowIso();
      await updateProposal(ws, params.id, fields as never);
      if (status === 'sent' && p.status !== 'sent') {
        const deal = await getDeal(ws, p.deal_id);
        if (deal) {
          const info = await leadInfo(ws, deal.lead_id);
          await fireEvent('proposal_sent', { ...info, record_id: params.id, proposal_id: params.id, deal_id: p.deal_id }, ctx);
        }
      }
      return ok({ id: params.id });
    },
  },

  // ---------- Clients & onboarding ----------
  {
    method: 'POST', path: '/api/clients', perm: 'clients:write',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const id = await createClient(ws, {
        lead_id: body.lead_id ? String(body.lead_id) : null,
        deal_id: body.deal_id ? String(body.deal_id) : null,
        name: String(body.name || 'New client'),
        services: String(body.services || ''), scope: String(body.scope || ''),
        promised_deadline: body.promised_deadline ? String(body.promised_deadline) : null,
        retainer_amount: Number(body.retainer_amount || 0),
        currency: String(body.currency || 'GBP'),
        billing_cycle: String(body.billing_cycle || 'none'),
        status: 'onboarding', onboarded_at: null,
      });
      if (body.with_checklist !== false) {
        for (const [i, title] of CHECKLIST.entries()) {
          await createOnboarding(ws, {
            client_id: id, title, status: 'open',
            due_at: new Date(Date.now() + (i + 1) * 2 * 86400000).toISOString(),
            assigned_to: ctx.user.id,
          });
        }
      }
      await auditLog(ws, ctx.user.id, 'create', 'client', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/clients/:id', perm: 'clients:write',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const c = await getClient(ws, params.id);
      if (!c) throw new ApiError('Client not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['name', 'services', 'scope', 'promised_deadline', 'currency', 'billing_cycle', 'status']) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      if (body.retainer_amount !== undefined) fields.retainer_amount = Number(body.retainer_amount || 0);
      if (body.status === 'active') fields.onboarded_at = nowIso();
      if (Object.keys(fields).length) {
        await updateClient(ws, params.id, { ...fields, updated_at: nowIso() } as never);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'PATCH', path: '/api/onboarding/:id', perm: 'clients:write',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const status = String(body.status || 'open');
      const n = await updateOnboarding(ws, params.id, { status, updated_at: nowIso() });
      if (!n) throw new ApiError('Onboarding item not found', 404);
      return ok({ id: params.id, status });
    },
  },

  // ---------- Invoices ----------
  {
    method: 'POST', path: '/api/invoices', perm: 'finance:manage',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const clientId = String(body.client_id || '');
      if (!(await getClient(ws, clientId))) throw new ApiError('Client not found', 404);
      const count = await countInvoices(ws);
      const id = await createInvoice(ws, {
        client_id: clientId,
        invoice_number: String(body.invoice_number || `INV-${new Date().getFullYear()}-${String(count + 54).padStart(3, '0')}`),
        amount: Number(body.amount || 0), currency: String(body.currency || 'GBP'),
        issue_date: body.issue_date ? String(body.issue_date) : nowIso().slice(0, 10),
        due_date: body.due_date ? String(body.due_date) : null,
        status: 'unpaid', paid_at: null, payment_reference: null,
        notes: body.notes ? String(body.notes) : null,
        is_recurring_retainer: !!body.is_recurring_retainer,
      });
      await auditLog(ws, ctx.user.id, 'create', 'invoice', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/invoices/:id', perm: 'finance:manage',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const inv = await getInvoice(ws, params.id);
      if (!inv) throw new ApiError('Invoice not found', 404);
      const status = body.status !== undefined ? String(body.status) : inv.status;
      const fields: Record<string, unknown> = { status, updated_at: nowIso() };
      for (const f of ['amount', 'currency', 'due_date', 'issue_date', 'payment_reference', 'notes', 'invoice_number'] as const) {
        if (body[f] !== undefined) fields[f] = body[f] === null ? null : body[f];
      }
      if (status === 'paid') fields.paid_at = body.paid_at ? String(body.paid_at) : nowIso();
      await updateInvoice(ws, params.id, fields as never);
      await auditLog(ws, ctx.user.id, 'update', 'invoice', params.id, { status });
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/invoices/:id', perm: 'finance:manage',
    handler: async ({ ctx, params }) => {
      await deleteInvoice(ctx.workspace!.id, params.id);
      return ok({ deleted: true });
    },
  },
];
