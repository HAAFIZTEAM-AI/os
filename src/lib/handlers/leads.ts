import { NextResponse } from 'next/server';
import type { RouteDef } from '../router';
import { ApiError, auditLog, ok } from '../api';
import {
  createActivity, createContact, createLead, deleteContact, deleteLeadCascade,
  findContactByEmail, findLeadByContactEmail, findLeadByDomain, getContact, getLead,
  listContactsByLead, listLeadsForExport, nowIso, updateContact, updateLead, updateLeadsBulk,
} from '../data';
import { computeScore, loadScoringRules } from '../scoring';
import { autoMapColumns, buildRows, normalizeDomain, parseCsv, toCsv, type ImportField } from '../csv';
import { safeHref } from '../security';
import { fireEvent } from '../automation';
import type { Lead } from '../types';

async function leadCtx(leadId: string, wsId: string): Promise<Record<string, unknown>> {
  const l = await getLead(wsId, leadId);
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
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const name = String(body.company_name || '').trim();
      if (!name) throw new ApiError('Company name is required');
      const websiteRaw = body.website ? String(body.website).trim() : null;
      const website = websiteRaw === null ? null : safeHref(websiteRaw);
      if (websiteRaw && websiteRaw !== '' && website === null) throw new ApiError('Website must be an http(s) URL');
      const domain = normalizeDomain(website);
      const email = body.business_email ? String(body.business_email).trim().toLowerCase() : null;

      // Duplicate detection within the workspace (domain + email).
      if (domain) {
        const dup = await findLeadByDomain(ws, domain);
        if (dup) throw new ApiError(`Duplicate lead: domain already used by "${dup.company_name}"`, 409);
      }
      if (email) {
        const dup = await findLeadByContactEmail(ws, email);
        if (dup) throw new ApiError(`Duplicate lead: email already used by "${dup.company_name}"`, 409);
      }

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
      const { score } = computeScore(lead, await loadScoringRules(ws));
      const id = await createLead(ws, {
        company_name: name, website, domain,
        industry: lead.industry, country: lead.country, company_type: lead.company_type,
        source: lead.source, status: lead.status, owner_id: lead.owner_id, score,
        notes: lead.notes, tags: lead.tags,
        budget_fit: !!body.budget_fit,
        decision_maker_identified: !!body.decision_maker_identified,
        archived: false, created_by: ctx.user.id,
      } as never);
      if (body.contact_name || email) {
        await createContact(ws, {
          lead_id: id,
          name: String(body.contact_name || 'Primary contact'),
          job_title: body.job_title ? String(body.job_title) : null,
          business_email: email, phone: body.phone ? String(body.phone) : null,
          linkedin_url: body.linkedin_url ? String(body.linkedin_url) : null,
          data_source: body.data_source ? String(body.data_source) : 'manual entry',
          lawful_basis_notes: body.lawful_basis_notes ? String(body.lawful_basis_notes) : null,
          do_not_contact: false,
        });
      }
      await createActivity(ws, {
        lead_id: id, deal_id: null, user_id: ctx.user.id,
        type: 'note', channel: 'system', summary: `Lead "${name}" created (score ${score})`, outcome: null,
      });
      await auditLog(ws, ctx.user.id, 'create', 'lead', id, { company_name: name });
      await fireEvent('lead_created', { ...(await leadCtx(id, ws)), record_id: id }, ctx);
      return ok({ id, score });
    },
  },
  {
    method: 'PATCH', path: '/api/leads/:id', perm: 'leads:write',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const before = await getLead(ws, params.id);
      if (!before) throw new ApiError('Lead not found', 404);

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
      if (merged.website !== before.website) merged.domain = normalizeDomain(merged.website ?? null);
      const { score } = computeScore(merged, await loadScoringRules(ws));

      await updateLead(ws, params.id, {
        company_name: merged.company_name, website: merged.website, domain: merged.domain ?? null,
        industry: merged.industry, country: merged.country, company_type: merged.company_type,
        source: merged.source, status: merged.status, owner_id: merged.owner_id, score,
        notes: merged.notes, tags: merged.tags,
        budget_fit: !!merged.budget_fit,
        decision_maker_identified: !!merged.decision_maker_identified,
        updated_at: nowIso(),
      } as never);

      if (merged.status && merged.status !== before.status) {
        await createActivity(ws, {
          lead_id: params.id, deal_id: null, user_id: ctx.user.id,
          type: 'status_change', channel: 'system',
          summary: `Status changed: ${before.status} → ${merged.status}`, outcome: merged.status,
        });
        await fireEvent('lead_status_changed', { ...(await leadCtx(params.id, ws)), status: merged.status }, ctx);
      }
      if (body.bulk_tag) {
        const tag = String(body.bulk_tag).trim();
        if (tag && !before.tags.split(',').includes(tag)) {
          await updateLead(ws, params.id, {
            tags: before.tags ? `${before.tags},${tag}` : tag, updated_at: nowIso(),
          });
        }
      }
      await auditLog(ws, ctx.user.id, 'update', 'lead', params.id, { fields: Object.keys(body) });
      return ok({ id: params.id, score });
    },
  },
  {
    method: 'POST', path: '/api/leads/bulk', perm: 'leads:write',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
      if (!ids.length) throw new ApiError('No leads selected');
      const action = String(body.action || '');
      const now = nowIso();
      if (action === 'assign_owner') {
        const owner = String(body.owner_id || '');
        await updateLeadsBulk(ws, ids, { owner_id: owner, updated_at: now });
      } else if (action === 'add_tag') {
        const tag = String(body.tag || '').trim();
        for (const id of ids) {
          const l = await getLead(ws, id);
          if (l && tag && !l.tags.split(',').includes(tag)) {
            await updateLead(ws, id, { tags: l.tags ? `${l.tags},${tag}` : tag, updated_at: now });
          }
        }
      } else if (action === 'archive') {
        await updateLeadsBulk(ws, ids, { archived: true, status: 'archived', updated_at: now } as never);
      } else if (action === 'set_status') {
        const status = String(body.status || '');
        await updateLeadsBulk(ws, ids, { status, updated_at: now });
      } else {
        throw new ApiError('Unknown bulk action');
      }
      await auditLog(ws, ctx.user.id, `bulk_${action}`, 'lead', null, { ids });
      return ok({ updated: ids.length });
    },
  },
  {
    method: 'DELETE', path: '/api/leads/:id', perm: 'leads:delete',
    handler: async ({ ctx, params }) => {
      const ws = ctx.workspace!.id;
      await deleteLeadCascade(ws, params.id);
      await auditLog(ws, ctx.user.id, 'delete', 'lead', params.id);
      return ok({ deleted: true });
    },
  },
  {
    method: 'POST', path: '/api/contacts', perm: 'contacts:write',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const leadId = String(body.lead_id || '');
      if (!(await getLead(ws, leadId))) throw new ApiError('Lead not found', 404);
      const email = body.business_email ? String(body.business_email).trim().toLowerCase() : null;
      if (email) {
        const dup = await findContactByEmail(ws, email);
        if (dup) throw new ApiError('A contact with this email already exists in the workspace', 409);
      }
      const id = await createContact(ws, {
        lead_id: leadId, name: String(body.name || '').trim() || 'Unnamed',
        job_title: body.job_title ? String(body.job_title) : null,
        business_email: email, phone: body.phone ? String(body.phone) : null,
        linkedin_url: body.linkedin_url ? String(body.linkedin_url) : null,
        data_source: body.data_source ? String(body.data_source) : 'manual entry',
        lawful_basis_notes: body.lawful_basis_notes ? String(body.lawful_basis_notes) : null,
        do_not_contact: false,
      });
      await auditLog(ws, ctx.user.id, 'create', 'contact', id, { lead_id: leadId });
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/contacts/:id', perm: 'contacts:write',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const c = await getContact(ws, params.id);
      if (!c) throw new ApiError('Contact not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['name', 'job_title', 'business_email', 'phone', 'linkedin_url', 'data_source', 'lawful_basis_notes']) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      if (body.do_not_contact !== undefined) {
        fields.do_not_contact = !!body.do_not_contact;
        await auditLog(ws, ctx.user.id, body.do_not_contact ? 'do_not_contact_on' : 'do_not_contact_off', 'contact', params.id);
      }
      if (Object.keys(fields).length) {
        await updateContact(ws, params.id, { ...fields, updated_at: nowIso() } as never);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/contacts/:id', perm: 'contacts:write',
    handler: async ({ ctx, params }) => {
      await deleteContact(ctx.workspace!.id, params.id);
      await auditLog(ctx.workspace!.id, ctx.user.id, 'delete', 'contact', params.id);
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
        async isDuplicate(domain: string | null, email: string | null): Promise<string | null> {
          if (domain) {
            const l = await findLeadByDomain(ws, domain);
            if (l) return `existing lead "${l.company_name}" (domain)`;
          }
          if (email) {
            const c = await findContactByEmail(ws, email);
            if (c) return `existing contact "${c.name}" (email)`;
          }
          return null;
        },
      };
      const built = await buildRows(rows.slice(1), mapping, checker);
      return ok({ headers, suggested_mapping: autoMapColumns(headers), mapping, ...built });
    },
  },
  {
    method: 'POST', path: '/api/import/commit', perm: 'leads:write',
    handler: async ({ ctx, body }) => {
      const text = String(body.text || '');
      const rows = parseCsv(text);
      if (rows.length < 2) throw new ApiError('CSV must contain a header row and data');
      const mapping = (body.mapping as Record<number, ImportField | null>) ?? autoMapColumns(rows[0]);
      const ws = ctx.workspace!.id;
      const source = String(body.source || 'csv_import');
      const checker = {
        async isDuplicate(domain: string | null, email: string | null): Promise<string | null> {
          if (domain && (await findLeadByDomain(ws, domain))) return 'dup';
          if (email && (await findContactByEmail(ws, email))) return 'dup';
          return null;
        },
      };
      const built = await buildRows(rows.slice(1), mapping, checker);
      const created: string[] = [];
      const skipped: { index: number; reason: string }[] = [];
      for (const r of built.rows) {
        if (r.errors.length) { skipped.push({ index: r.index, reason: r.errors.join('; ') }); continue; }
        if (r.duplicateOf) { skipped.push({ index: r.index, reason: `duplicate of ${r.duplicateOf}` }); continue; }
        const domain = normalizeDomain(r.values.website ?? null);
        const { score } = computeScore(
          { website: r.values.website, industry: r.values.industry, source, company_type: r.values.company_type } as Partial<Lead>,
          await loadScoringRules(ws),
        );
        const id = await createLead(ws, {
          company_name: r.values.company_name!,
          website: r.values.website ?? null, domain,
          industry: r.values.industry ?? null, country: r.values.country ?? null,
          company_type: r.values.company_type ?? 'unknown', source, status: r.values.status || 'new',
          owner_id: ctx.user.id, score, notes: r.values.notes ?? null, tags: r.values.tags ?? '',
          budget_fit: false, decision_maker_identified: !!r.values.contact_name,
          archived: false, created_by: ctx.user.id,
        } as never);
        if (r.values.contact_name || r.values.business_email) {
          await createContact(ws, {
            lead_id: id,
            name: r.values.contact_name || 'Primary contact',
            job_title: r.values.job_title ?? null,
            business_email: r.values.business_email?.toLowerCase() ?? null,
            phone: r.values.phone ?? null, linkedin_url: r.values.linkedin_url ?? null,
            data_source: 'CSV import', lawful_basis_notes: null, do_not_contact: false,
          });
        }
        await createActivity(ws, {
          lead_id: id, deal_id: null, user_id: ctx.user.id,
          type: 'import', channel: 'system', summary: `Imported from CSV (row ${r.index})`, outcome: null,
        });
        created.push(id);
      }
      await auditLog(ws, ctx.user.id, 'import', 'lead', null, { created: created.length, skipped: skipped.length });
      // Fire lead_created for each imported lead (automations match their own conditions).
      for (const id of created) await fireEvent('lead_created', await leadCtx(id, ws), ctx);
      return ok({ created: created.length, skipped, created_ids: created });
    },
  },
  {
    method: 'GET', path: '/api/export/leads', perm: 'export:data', noBody: true,
    handler: async ({ ctx }) => {
      const ws = ctx.workspace!.id;
      const leads = await listLeadsForExport(ws);
      const csv = toCsv(
        ['company_name', 'website', 'industry', 'country', 'company_type', 'source', 'status', 'score', 'owner', 'tags', 'created_at'],
        leads.map((l) => [l.company_name, l.website, l.industry, l.country, l.company_type, l.source, l.status, l.score, l.owner_name, l.tags, l.created_at]),
      );
      await auditLog(ws, ctx.user.id, 'export', 'lead', null, { count: leads.length });
      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="leads-export-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    },
  },
];
