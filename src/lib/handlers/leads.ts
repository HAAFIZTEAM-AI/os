import { NextResponse } from 'next/server';
import type { RouteDef } from '../router';
import { ApiError, auditLog, ok } from '../api';
import { all, get, insert, newId, nowIso, run, tx } from '../db';
import { computeScore, loadScoringRules } from '../scoring';
import { autoMapColumns, buildRows, normalizeDomain, parseCsv, toCsv, type ImportField } from '../csv';
import { fireEvent } from '../automation';
import type { Lead } from '../types';

function leadCtx(leadId: string, wsId: string): Record<string, unknown> {
  const l = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', leadId, wsId);
  if (!l) throw new ApiError('Lead not found', 404);
  return {
    workspace_id: wsId, record_id: l.id, lead_id: l.id, owner_id: l.owner_id,
    company_name: l.company_name, website: l.website, industry: l.industry,
    source: l.source, status: l.status,
  };
}

export const leadRoutes: RouteDef[] = [
  {
    method: 'POST', path: '/api/leads', perm: 'leads:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const name = String(body.company_name || '').trim();
      if (!name) throw new ApiError('Company name is required');
      const website = body.website ? String(body.website).trim() : null;
      const domain = normalizeDomain(website);
      const email = body.business_email ? String(body.business_email).trim().toLowerCase() : null;

      // Duplicate detection within the workspace (domain + email).
      if (domain) {
        const dup = get<{ id: string; company_name: string }>(
          'SELECT id, company_name FROM leads WHERE workspace_id = ? AND domain = ? AND archived = 0', ws, domain);
        if (dup) throw new ApiError(`Duplicate lead: domain already used by "${dup.company_name}"`, 409);
      }
      if (email) {
        const dup = get<{ company_name: string }>(
          `SELECT l.company_name FROM contacts c JOIN leads l ON l.id = c.lead_id
           WHERE c.workspace_id = ? AND LOWER(c.business_email) = ?`, ws, email);
        if (dup) throw new ApiError(`Duplicate lead: email already used by "${dup.company_name}"`, 409);
      }

      const id = newId('led');
      const now = nowIso();
      const lead: Partial<Lead> = {
        company_name: name, website, domain,
        industry: body.industry ? String(body.industry) : null,
        country: body.country ? String(body.country) : null,
        company_type: body.company_type ? String(body.company_type) : 'unknown',
        source: body.source ? String(body.source) : 'manual',
        status: body.status ? String(body.status) : 'new',
        owner_id: body.owner_id ? String(body.owner_id) : ctx.user.id,
        notes: body.notes ? String(body.notes) : null,
        tags: body.tags ? String(body.tags) : '',
        budget_fit: body.budget_fit ? 1 : 0,
        decision_maker_identified: body.decision_maker_identified ? 1 : 0,
      };
      const { score } = computeScore(lead, loadScoringRules(ws));
      insert('leads', {
        id, workspace_id: ws, company_name: name, website, domain,
        industry: lead.industry, country: lead.country, company_type: lead.company_type,
        source: lead.source, status: lead.status, owner_id: lead.owner_id, score,
        notes: lead.notes, tags: lead.tags, budget_fit: lead.budget_fit,
        decision_maker_identified: lead.decision_maker_identified, archived: 0,
        created_by: ctx.user.id, created_at: now, updated_at: now,
      });
      if (body.contact_name || email) {
        insert('contacts', {
          id: newId('con'), workspace_id: ws, lead_id: id,
          name: String(body.contact_name || 'Primary contact'),
          job_title: body.job_title ? String(body.job_title) : null,
          business_email: email, phone: body.phone ? String(body.phone) : null,
          linkedin_url: body.linkedin_url ? String(body.linkedin_url) : null,
          data_source: body.data_source ? String(body.data_source) : 'manual entry',
          lawful_basis_notes: body.lawful_basis_notes ? String(body.lawful_basis_notes) : null,
          do_not_contact: 0, created_at: now, updated_at: now,
        });
      }
      insert('activities', {
        id: newId('act'), workspace_id: ws, lead_id: id, deal_id: null, user_id: ctx.user.id,
        type: 'note', channel: 'system', summary: `Lead "${name}" created (score ${score})`, outcome: null, timestamp: now,
      });
      auditLog(ws, ctx.user.id, 'create', 'lead', id, { company_name: name });
      fireEvent('lead_created', { ...leadCtx(id, ws), record_id: id }, ctx);
      return ok({ id, score });
    },
  },
  {
    method: 'PATCH', path: '/api/leads/:id', perm: 'leads:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const before = get<Lead>('SELECT * FROM leads WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!before) throw new ApiError('Lead not found', 404);
      const now = nowIso();

      const merged: Partial<Lead> = {
        company_name: body.company_name !== undefined ? String(body.company_name) : before.company_name,
        website: body.website !== undefined ? (body.website ? String(body.website) : null) : before.website,
        industry: body.industry !== undefined ? (body.industry ? String(body.industry) : null) : before.industry,
        country: body.country !== undefined ? (body.country ? String(body.country) : null) : before.country,
        company_type: body.company_type !== undefined ? String(body.company_type) : before.company_type,
        source: body.source !== undefined ? String(body.source) : before.source,
        status: body.status !== undefined ? String(body.status) : before.status,
        owner_id: body.owner_id !== undefined ? (body.owner_id ? String(body.owner_id) : null) : before.owner_id,
        notes: body.notes !== undefined ? (body.notes ? String(body.notes) : null) : before.notes,
        tags: body.tags !== undefined ? String(body.tags) : before.tags,
        budget_fit: body.budget_fit !== undefined ? (body.budget_fit ? 1 : 0) : before.budget_fit,
        decision_maker_identified: body.decision_maker_identified !== undefined
          ? (body.decision_maker_identified ? 1 : 0) : before.decision_maker_identified,
      };
      if (merged.website !== before.website) merged.domain = normalizeDomain(merged.website);
      const { score } = computeScore(merged, loadScoringRules(ws));

      run(
        `UPDATE leads SET company_name=?, website=?, domain=?, industry=?, country=?, company_type=?, source=?,
         status=?, owner_id=?, score=?, notes=?, tags=?, budget_fit=?, decision_maker_identified=?, updated_at=?
         WHERE id=? AND workspace_id=?`,
        merged.company_name, merged.website, merged.domain ?? null, merged.industry, merged.country,
        merged.company_type, merged.source, merged.status, merged.owner_id, score, merged.notes,
        merged.tags, merged.budget_fit, merged.decision_maker_identified, now, params.id, ws,
      );

      if (merged.status && merged.status !== before.status) {
        insert('activities', {
          id: newId('act'), workspace_id: ws, lead_id: params.id, deal_id: null, user_id: ctx.user.id,
          type: 'status_change', channel: 'system',
          summary: `Status changed: ${before.status} → ${merged.status}`, outcome: merged.status, timestamp: now,
        });
        fireEvent('lead_status_changed', { ...leadCtx(params.id, ws), status: merged.status }, ctx);
      }
      if (body.bulk_tag) {
        const tag = String(body.bulk_tag).trim();
        if (tag && !before.tags.split(',').includes(tag)) {
          run('UPDATE leads SET tags = ?, updated_at = ? WHERE id = ? AND workspace_id = ?',
            before.tags ? `${before.tags},${tag}` : tag, now, params.id, ws);
        }
      }
      auditLog(ws, ctx.user.id, 'update', 'lead', params.id, { fields: Object.keys(body) });
      return ok({ id: params.id, score });
    },
  },
  {
    method: 'POST', path: '/api/leads/bulk', perm: 'leads:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
      if (!ids.length) throw new ApiError('No leads selected');
      const action = String(body.action || '');
      const now = nowIso();
      const placeholders = ids.map(() => '?').join(',');
      if (action === 'assign_owner') {
        const owner = String(body.owner_id || '');
        run(`UPDATE leads SET owner_id = ?, updated_at = ? WHERE workspace_id = ? AND id IN (${placeholders})`, owner, now, ws, ...ids);
      } else if (action === 'add_tag') {
        const tag = String(body.tag || '').trim();
        for (const id of ids) {
          const l = get<{ tags: string }>('SELECT tags FROM leads WHERE id = ? AND workspace_id = ?', id, ws);
          if (l && tag && !l.tags.split(',').includes(tag)) {
            run('UPDATE leads SET tags = ?, updated_at = ? WHERE id = ? AND workspace_id = ?',
              l.tags ? `${l.tags},${tag}` : tag, now, id, ws);
          }
        }
      } else if (action === 'archive') {
        run(`UPDATE leads SET archived = 1, status = 'archived', updated_at = ? WHERE workspace_id = ? AND id IN (${placeholders})`, now, ws, ...ids);
      } else if (action === 'set_status') {
        const status = String(body.status || '');
        run(`UPDATE leads SET status = ?, updated_at = ? WHERE workspace_id = ? AND id IN (${placeholders})`, status, now, ws, ...ids);
      } else {
        throw new ApiError('Unknown bulk action');
      }
      auditLog(ws, ctx.user.id, `bulk_${action}`, 'lead', null, { ids });
      return ok({ updated: ids.length });
    },
  },
  {
    method: 'DELETE', path: '/api/leads/:id', perm: 'leads:delete',
    handler: ({ ctx, params }) => {
      const ws = ctx.workspace!.id;
      tx(() => {
        for (const t of ['contacts', 'activities', 'tasks', 'audits', 'outreach_messages', 'meetings']) {
          run(`DELETE FROM ${t} WHERE workspace_id = ? AND lead_id = ?`, ws, params.id);
        }
        run('DELETE FROM proposals WHERE workspace_id = ? AND lead_id = ?', ws, params.id);
        run('DELETE FROM deals WHERE workspace_id = ? AND lead_id = ?', ws, params.id);
        run('DELETE FROM leads WHERE workspace_id = ? AND id = ?', ws, params.id);
      });
      auditLog(ws, ctx.user.id, 'delete', 'lead', params.id);
      return ok({ deleted: true });
    },
  },
  {
    method: 'POST', path: '/api/contacts', perm: 'contacts:write',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const leadId = String(body.lead_id || '');
      if (!get('SELECT id FROM leads WHERE id = ? AND workspace_id = ?', leadId, ws)) throw new ApiError('Lead not found', 404);
      const email = body.business_email ? String(body.business_email).trim().toLowerCase() : null;
      if (email) {
        const dup = get('SELECT id FROM contacts WHERE workspace_id = ? AND LOWER(business_email) = ?', ws, email);
        if (dup) throw new ApiError('A contact with this email already exists in the workspace', 409);
      }
      const id = newId('con');
      insert('contacts', {
        id, workspace_id: ws, lead_id: leadId, name: String(body.name || '').trim() || 'Unnamed',
        job_title: body.job_title ? String(body.job_title) : null,
        business_email: email, phone: body.phone ? String(body.phone) : null,
        linkedin_url: body.linkedin_url ? String(body.linkedin_url) : null,
        data_source: body.data_source ? String(body.data_source) : 'manual entry',
        lawful_basis_notes: body.lawful_basis_notes ? String(body.lawful_basis_notes) : null,
        do_not_contact: 0, created_at: nowIso(), updated_at: nowIso(),
      });
      auditLog(ws, ctx.user.id, 'create', 'contact', id, { lead_id: leadId });
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/contacts/:id', perm: 'contacts:write',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const c = get('SELECT * FROM contacts WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!c) throw new ApiError('Contact not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['name', 'job_title', 'business_email', 'phone', 'linkedin_url', 'data_source', 'lawful_basis_notes']) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      if (body.do_not_contact !== undefined) {
        fields.do_not_contact = body.do_not_contact ? 1 : 0;
        auditLog(ws, ctx.user.id, body.do_not_contact ? 'do_not_contact_on' : 'do_not_contact_off', 'contact', params.id);
      }
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE contacts SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=? AND workspace_id=?`,
          ...keys.map((k) => fields[k]), nowIso(), params.id, ws);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/contacts/:id', perm: 'contacts:write',
    handler: ({ ctx, params }) => {
      run('DELETE FROM contacts WHERE id = ? AND workspace_id = ?', params.id, ctx.workspace!.id);
      auditLog(ctx.workspace!.id, ctx.user.id, 'delete', 'contact', params.id);
      return ok({ deleted: true });
    },
  },
  {
    method: 'POST', path: '/api/import/preview', perm: 'leads:write',
    handler: async ({ ctx, body }) => {
      const text = String(body.text || '');
      if (!text.trim()) throw new ApiError('CSV text is required');
      const rows = parseCsv(text);
      if (rows.length < 2) throw new ApiError('CSV must contain a header row and at least one data row');
      const headers = rows[0];
      const mapping = (body.mapping as Record<number, ImportField | null>) ?? autoMapColumns(headers);
      const ws = ctx.workspace!.id;
      const checker = {
        isDuplicate(domain: string | null, email: string | null): string | null {
          if (domain) {
            const l = get<{ company_name: string }>('SELECT company_name FROM leads WHERE workspace_id = ? AND domain = ?', ws, domain);
            if (l) return `existing lead "${l.company_name}" (domain)`;
          }
          if (email) {
            const c = get<{ name: string }>(
              `SELECT c.name FROM contacts c WHERE c.workspace_id = ? AND LOWER(c.business_email) = ?`, ws, email);
            if (c) return `existing contact "${c.name}" (email)`;
          }
          return null;
        },
      };
      const built = buildRows(rows.slice(1), mapping, checker);
      return ok({ headers, suggested_mapping: autoMapColumns(headers), mapping, ...built });
    },
  },
  {
    method: 'POST', path: '/api/import/commit', perm: 'leads:write',
    handler: ({ ctx, body }) => {
      const text = String(body.text || '');
      const rows = parseCsv(text);
      if (rows.length < 2) throw new ApiError('CSV must contain a header row and data');
      const mapping = (body.mapping as Record<number, ImportField | null>) ?? autoMapColumns(rows[0]);
      const ws = ctx.workspace!.id;
      const source = String(body.source || 'csv_import');
      const checker = {
        isDuplicate(domain: string | null, email: string | null): string | null {
          if (domain && get('SELECT id FROM leads WHERE workspace_id = ? AND domain = ?', ws, domain)) return 'dup';
          if (email && get('SELECT id FROM contacts WHERE workspace_id = ? AND LOWER(business_email) = ?', ws, email)) return 'dup';
          return null;
        },
      };
      const built = buildRows(rows.slice(1), mapping, checker);
      const created: string[] = [];
      const skipped: { index: number; reason: string }[] = [];
      const now = nowIso();
      tx(() => {
        for (const r of built.rows) {
          if (r.errors.length) { skipped.push({ index: r.index, reason: r.errors.join('; ') }); continue; }
          if (r.duplicateOf) { skipped.push({ index: r.index, reason: `duplicate of ${r.duplicateOf}` }); continue; }
          const id = newId('led');
          const domain = normalizeDomain(r.values.website);
          const { score } = computeScore(
            { website: r.values.website, industry: r.values.industry, source, company_type: r.values.company_type } as Partial<Lead>,
            loadScoringRules(ws),
          );
          insert('leads', {
            id, workspace_id: ws,
            company_name: r.values.company_name!,
            website: r.values.website ?? null, domain,
            industry: r.values.industry ?? null, country: r.values.country ?? null,
            company_type: r.values.company_type ?? 'unknown', source, status: r.values.status || 'new',
            owner_id: ctx.user.id, score, notes: r.values.notes ?? null, tags: r.values.tags ?? '',
            budget_fit: 0, decision_maker_identified: r.values.contact_name ? 1 : 0,
            archived: 0, created_by: ctx.user.id, created_at: now, updated_at: now,
          });
          if (r.values.contact_name || r.values.business_email) {
            insert('contacts', {
              id: newId('con'), workspace_id: ws, lead_id: id,
              name: r.values.contact_name || 'Primary contact',
              job_title: r.values.job_title ?? null,
              business_email: r.values.business_email?.toLowerCase() ?? null,
              phone: r.values.phone ?? null, linkedin_url: r.values.linkedin_url ?? null,
              data_source: 'CSV import', lawful_basis_notes: null, do_not_contact: 0,
              created_at: now, updated_at: now,
            });
          }
          insert('activities', {
            id: newId('act'), workspace_id: ws, lead_id: id, deal_id: null, user_id: ctx.user.id,
            type: 'import', channel: 'system', summary: `Imported from CSV (row ${r.index})`, outcome: null, timestamp: now,
          });
          created.push(id);
        }
      });
      auditLog(ws, ctx.user.id, 'import', 'lead', null, { created: created.length, skipped: skipped.length });
      // Fire lead_created for each imported lead (automations like website-form rules only match their conditions).
      for (const id of created) fireEvent('lead_created', leadCtx(id, ws), ctx);
      return ok({ created: created.length, skipped, created_ids: created });
    },
  },
  {
    method: 'GET', path: '/api/export/leads', perm: 'export:data', noBody: true,
    handler: ({ ctx }) => {
      const ws = ctx.workspace!.id;
      const leads = all<Lead & { owner_name: string | null }>(
        `SELECT l.*, u.name AS owner_name FROM leads l LEFT JOIN users u ON u.id = l.owner_id
         WHERE l.workspace_id = ? AND l.archived = 0 ORDER BY l.created_at DESC`, ws);
      const csv = toCsv(
        ['company_name', 'website', 'industry', 'country', 'company_type', 'source', 'status', 'score', 'owner', 'tags', 'created_at'],
        leads.map((l) => [l.company_name, l.website, l.industry, l.country, l.company_type, l.source, l.status, l.score, l.owner_name, l.tags, l.created_at]),
      );
      auditLog(ws, ctx.user.id, 'export', 'lead', null, { count: leads.length });
      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="leads-export-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    },
  },
];
