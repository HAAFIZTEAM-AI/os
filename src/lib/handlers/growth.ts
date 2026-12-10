import type { RouteDef } from '../router';
import { ApiError, auditLog, ok } from '../api';
import { get, insert, newId, nowIso, run } from '../db';
import { fireEvent } from '../automation';
import { generateAudit, generateOutreach, providerName } from '../ai';
import type { Contact, Lead } from '../types';

export const growthRoutes: RouteDef[] = [
  // ---------- AI website audit ----------
  {
    method: 'POST', path: '/api/leads/:id/audit', perm: 'audits:generate',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const lead = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!lead) throw new ApiError('Lead not found', 404);
      const website = String(body.website_url || lead.website || '').trim();
      if (!website) throw new ApiError('A website URL is required to generate an audit');

      const result = await generateAudit({
        website_url: website,
        company_name: lead.company_name,
        industry: lead.industry,
        country: lead.country,
        user_notes: body.user_notes ? String(body.user_notes) : lead.notes,
      });

      const id = newId('aud');
      insert('audits', {
        id, workspace_id: ws, lead_id: lead.id, website_url: website,
        observations_json: JSON.stringify(result.observations),
        recommendations_json: JSON.stringify(result.recommendations),
        outreach_angle: result.outreach_angle, ai_model: result.ai_model,
        reviewed_by: null, status: 'draft', created_at: nowIso(), updated_at: nowIso(),
      });
      insert('activities', {
        id: newId('act'), workspace_id: ws, lead_id: lead.id, deal_id: null, user_id: ctx.user.id,
        type: 'note', channel: 'system',
        summary: `AI audit draft generated (${result.ai_model}) — awaiting salesperson review`, outcome: null, timestamp: nowIso(),
      });
      auditLog(ws, ctx.user.id, 'generate', 'audit', id, { lead_id: lead.id, model: result.ai_model });
      return ok({ id, ...result, provider: providerName() });
    },
  },
  {
    method: 'PATCH', path: '/api/audits/:id', perm: 'audits:approve',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const a = get<{ id: string; lead_id: string; status: string; website_url: string }>(
        'SELECT * FROM audits WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!a) throw new ApiError('Audit not found', 404);
      const status = String(body.status || a.status);
      if (!['draft', 'approved', 'rejected'].includes(status)) throw new ApiError('Invalid status');
      run('UPDATE audits SET status = ?, reviewed_by = ?, updated_at = ? WHERE id = ? AND workspace_id = ?',
        status, ctx.user.id, nowIso(), params.id, ws);
      insert('activities', {
        id: newId('act'), workspace_id: ws, lead_id: a.lead_id, deal_id: null, user_id: ctx.user.id,
        type: 'note', channel: 'system', summary: `Audit ${status} by ${ctx.user.name}`, outcome: status, timestamp: nowIso(),
      });
      if (status === 'approved' && a.status !== 'approved') {
        const lead = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', a.lead_id, ws);
        fireEvent('audit_approved', {
          workspace_id: ws, record_id: a.id, lead_id: a.lead_id, audit_id: a.id,
          owner_id: lead?.owner_id, company_name: lead?.company_name, website: a.website_url,
        }, ctx);
      }
      auditLog(ws, ctx.user.id, status, 'audit', params.id);
      return ok({ id: params.id, status });
    },
  },

  // ---------- Outreach ----------
  {
    method: 'POST', path: '/api/outreach/generate', perm: 'outreach:write',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const leadId = String(body.lead_id || '');
      const lead = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', leadId, ws);
      if (!lead) throw new ApiError('Lead not found', 404);
      const contact = body.contact_id
        ? get<Contact>('SELECT * FROM contacts WHERE id = ? AND workspace_id = ?', String(body.contact_id), ws)
        : get<Contact>('SELECT * FROM contacts WHERE lead_id = ? AND workspace_id = ? ORDER BY created_at LIMIT 1', leadId, ws);
      const template = body.template_id
        ? get<{ subject: string; body: string }>('SELECT * FROM templates WHERE id = ? AND workspace_id = ?', String(body.template_id), ws)
        : get<{ subject: string; body: string }>("SELECT * FROM templates WHERE workspace_id = ? AND category = 'initial_outreach'", ws);

      const result = await generateOutreach({
        company_name: lead.company_name,
        contact_name: contact?.name ?? null,
        industry: lead.industry,
        website: lead.website,
        observation: body.observation ? String(body.observation) : null,
        template_subject: template?.subject ?? null,
        template_body: template?.body ?? null,
        sender_name: ctx.user.name,
        sender_company: ctx.workspace!.agency_name,
      });
      return ok(result);
    },
  },
  {
    method: 'POST', path: '/api/outreach', perm: 'outreach:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const leadId = String(body.lead_id || '');
      const lead = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', leadId, ws);
      if (!lead) throw new ApiError('Lead not found', 404);
      const contact = body.contact_id
        ? get<Contact>('SELECT * FROM contacts WHERE id = ? AND workspace_id = ?', String(body.contact_id), ws)
        : null;
      if (contact && contact.do_not_contact) {
        throw new ApiError('This contact is on the do-not-contact list', 409);
      }
      const id = newId('out');
      insert('outreach_messages', {
        id, workspace_id: ws, lead_id: leadId, contact_id: contact?.id ?? null,
        channel: String(body.channel || 'email'),
        template_id: body.template_id ? String(body.template_id) : null,
        subject: String(body.subject || ''),
        draft: String(body.draft || ''),
        approval_status: 'pending_approval', sent_at: null, reply_status: 'none',
        do_not_contact_blocked: 0, created_by: ctx.user.id, created_at: nowIso(), updated_at: nowIso(),
      });
      auditLog(ws, ctx.user.id, 'create', 'outreach', id, { lead_id: leadId });
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/outreach/:id', perm: 'outreach:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const m = get<{ id: string; approval_status: string }>(
        'SELECT * FROM outreach_messages WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!m) throw new ApiError('Message not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['subject', 'draft', 'channel', 'reply_status'] as const) {
        if (body[f] !== undefined) fields[f] = String(body[f]);
      }
      if (body.approval_status !== undefined) {
        const s = String(body.approval_status);
        if (!['draft', 'pending_approval', 'approved', 'rejected'].includes(s)) throw new ApiError('Invalid approval status');
        if (s !== m.approval_status) auditLog(ws, ctx.user.id, `outreach_${s}`, 'outreach', params.id);
        fields.approval_status = s;
      }
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE outreach_messages SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=? AND workspace_id=?`,
          ...keys.map((k) => fields[k]), nowIso(), params.id, ws);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'POST', path: '/api/outreach/:id/send', perm: 'outreach:send',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const m = get<{ id: string; lead_id: string; contact_id: string | null; approval_status: string; sent_at: string | null }>(
        'SELECT * FROM outreach_messages WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!m) throw new ApiError('Message not found', 404);
      const lead = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', m.lead_id, ws)!;
      const contact = m.contact_id
        ? get<Contact>('SELECT * FROM contacts WHERE id = ?', m.contact_id)
        : get<Contact>('SELECT * FROM contacts WHERE lead_id = ? AND workspace_id = ? ORDER BY created_at LIMIT 1', m.lead_id, ws);

      // Suppression check before any send (brief section 8/14).
      if (contact && contact.do_not_contact) {
        run('UPDATE outreach_messages SET do_not_contact_blocked = 1, updated_at = ? WHERE id = ?', nowIso(), params.id);
        auditLog(ws, ctx.user.id, 'send_blocked_dnc', 'outreach', params.id, { contact_id: contact.id });
        throw new ApiError('Send blocked: contact is on the do-not-contact list', 409);
      }
      if (m.approval_status !== 'approved' && !body.force) {
        throw new ApiError('Message must be approved before sending', 409);
      }
      run("UPDATE outreach_messages SET approval_status = 'sent', sent_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ?",
        nowIso(), nowIso(), params.id, ws);
      insert('activities', {
        id: newId('act'), workspace_id: ws, lead_id: m.lead_id, deal_id: null, user_id: ctx.user.id,
        type: 'email', channel: body.channel === 'linkedin' ? 'linkedin' : 'email',
        summary: `Outreach ${body.channel === 'linkedin' ? 'LinkedIn message' : 'email'} sent manually${body.sent_note ? `: ${String(body.sent_note)}` : ''}`,
        outcome: 'sent', timestamp: nowIso(),
      });
      fireEvent('outreach_logged', {
        workspace_id: ws, record_id: params.id, lead_id: m.lead_id,
        owner_id: lead.owner_id, company_name: lead.company_name, sent_at: nowIso(),
        no_reply: 'no', dedupe: 'sent',
      }, ctx);
      auditLog(ws, ctx.user.id, 'send', 'outreach', params.id);
      return ok({ id: params.id, sent: true, note: 'MVP sends manually or via a connected provider; the sent event is logged.' });
    },
  },
  {
    method: 'DELETE', path: '/api/outreach/:id', perm: 'outreach:write',
    handler: ({ ctx, params }) => {
      run('DELETE FROM outreach_messages WHERE id = ? AND workspace_id = ?', params.id, ctx.workspace!.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Templates ----------
  {
    method: 'POST', path: '/api/templates', perm: 'templates:manage',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const id = newId('tpl');
      insert('templates', {
        id, workspace_id: ws, name: String(body.name || 'Untitled'),
        category: String(body.category || 'custom'), channel: String(body.channel || 'email'),
        subject: String(body.subject || ''), body: String(body.body || ''),
        created_at: nowIso(), updated_at: nowIso(),
      });
      auditLog(ws, ctx.user.id, 'create', 'template', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/templates/:id', perm: 'templates:manage',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const t = get('SELECT * FROM templates WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!t) throw new ApiError('Template not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['name', 'category', 'channel', 'subject', 'body'] as const) {
        if (body[f] !== undefined) fields[f] = String(body[f]);
      }
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE templates SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=? AND workspace_id=?`,
          ...keys.map((k) => fields[k]), nowIso(), params.id, ws);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/templates/:id', perm: 'templates:manage',
    handler: ({ ctx, params }) => {
      run('DELETE FROM templates WHERE id = ? AND workspace_id = ?', params.id, ctx.workspace!.id);
      return ok({ deleted: true });
    },
  },
];
