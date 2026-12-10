import type { RouteDef } from '../router';
import { ApiError, auditLog, ok, requireSuperAdmin } from '../api';
import {
  createAutomationRule, createDealStage, createMembership, createUser, createWorkspace,
  getMembership, getWorkspace, getWorkspaceBySlug, listAllWorkspaces, listAutomationRuns,
  listAutomationRules, listScoringRules, listWorkspaceUsers, nowIso,
  updateAutomationRule, updateMembership, updateScoringRule, updateWorkspace, updateUser,
  deleteScoringRule, setSetting,
} from '../data';
import { hashPassword } from '../auth';
import { sweepDue } from '../automation';

export const adminRoutes: RouteDef[] = [
  // ---------- Users & roles (agency) ----------
  {
    method: 'GET', path: '/api/users', perm: 'users:manage', noBody: true,
    handler: async ({ ctx }) => {
      const users = await listWorkspaceUsers(ctx.workspace!.id);
      return ok(users);
    },
  },
  {
    method: 'POST', path: '/api/users', perm: 'users:manage',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim();
      const role = String(body.role || 'executive');
      if (!email || !name) throw new ApiError('Name and email are required');
      if (!['owner', 'manager', 'executive', 'analyst'].includes(role)) throw new ApiError('Invalid role');
      const { getUserByEmail } = await import('../data');
      const existing = await getUserByEmail(email);
      let userId: string | undefined = existing?.id;
      const tempPassword = String(body.password || `Temp-${Math.random().toString(36).slice(2, 10)}!`);
      if (!userId) {
        const created = await createUser({
          email, password_hash: hashPassword(tempPassword), name,
          is_super_admin: false, status: 'active',
        });
        userId = created.id;
      }
      const uid = userId;
      const already = await getMembership(ws, uid);
      if (already) throw new ApiError('User is already a member of this workspace', 409);
      await createMembership({
        user_id: uid, workspace_id: ws, role,
        invited_by: ctx.user.id, status: 'active',
      });
      await auditLog(ws, ctx.user.id, 'invite', 'user', uid, { role, email });
      return ok({ id: uid, temp_password: existing ? undefined : tempPassword });
    },
  },
  {
    method: 'PATCH', path: '/api/users/:id', perm: 'users:manage',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const m = await getMembership(ws, params.id);
      if (!m) throw new ApiError('Membership not found', 404);
      if (body.role !== undefined) {
        const role = String(body.role);
        if (!['owner', 'manager', 'executive', 'analyst'].includes(role)) throw new ApiError('Invalid role');
        await updateMembership(ws, params.id, { role });
      }
      if (body.status !== undefined) {
        await updateMembership(ws, params.id, { status: String(body.status) });
      }
      if (body.reset_password) {
        await updateUser(params.id, { password_hash: hashPassword(String(body.reset_password)), updated_at: nowIso() });
      }
      await auditLog(ws, ctx.user.id, 'update', 'user', params.id, { fields: Object.keys(body) });
      return ok({ id: params.id });
    },
  },

  // ---------- Workspace settings ----------
  {
    method: 'PATCH', path: '/api/settings/workspace', perm: 'settings:manage',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const fields: Record<string, unknown> = {};
      for (const f of ['agency_name', 'timezone', 'currency_default', 'logo_url'] as const) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      if (body.email_settings !== undefined) fields.email_settings_json = JSON.stringify(body.email_settings);
      const keys = Object.keys(fields);
      if (keys.length) {
        await updateWorkspace(ws, { ...fields, updated_at: nowIso() } as never);
      }
      await auditLog(ws, ctx.user.id, 'update', 'workspace', ws, { fields: keys });
      return ok({ id: ws });
    },
  },
  {
    method: 'POST', path: '/api/settings/ai', perm: 'settings:manage',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      // AI provider keys are server-side only (env vars). This stores non-secret preferences.
      const value = JSON.stringify({
        approval_mode: String(body.approval_mode || 'human'),
        default_template_category: String(body.default_template_category || 'initial_outreach'),
      });
      await setSetting(ws, 'ai', value);
      await auditLog(ws, ctx.user.id, 'update', 'settings', 'ai');
      return ok({ saved: true });
    },
  },

  // ---------- Scoring rules ----------
  {
    method: 'GET', path: '/api/scoring-rules', perm: 'settings:manage', noBody: true,
    handler: async ({ ctx }) => ok(await listScoringRules(ctx.workspace!.id)),
  },
  {
    method: 'POST', path: '/api/scoring-rules', perm: 'settings:manage',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const { createScoringRule } = await import('../data');
      await createScoringRule(ws, {
        name: String(body.name || 'Rule'),
        field: String(body.field || 'industry'),
        operator: String(body.operator || 'equals'),
        value: String(body.value || ''),
        points: Number(body.points ?? 10),
        active: body.active !== false,
      });
      return ok({ saved: true });
    },
  },
  {
    method: 'PATCH', path: '/api/scoring-rules/:id', perm: 'settings:manage',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const fields: Record<string, unknown> = {};
      for (const f of ['name', 'field', 'operator', 'value'] as const) {
        if (body[f] !== undefined) fields[f] = String(body[f]);
      }
      if (body.points !== undefined) fields.points = Number(body.points);
      if (body.active !== undefined) fields.active = !!body.active;
      if (Object.keys(fields).length) {
        const n = await updateScoringRule(ws, params.id, { ...fields, updated_at: nowIso() } as never);
        if (!n) throw new ApiError('Rule not found', 404);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/scoring-rules/:id', perm: 'settings:manage',
    handler: async ({ ctx, params }) => {
      await deleteScoringRule(ctx.workspace!.id, params.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Automation rules & runs ----------
  {
    method: 'GET', path: '/api/automations', perm: 'automations:manage', noBody: true,
    handler: async ({ ctx }) => {
      const ws = ctx.workspace!.id;
      return ok({
        rules: await listAutomationRules(ws),
        runs: await listAutomationRuns(ws),
      });
    },
  },
  {
    method: 'POST', path: '/api/automations', perm: 'automations:manage',
    handler: async ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      // Accept either structured conditions/actions or the flat simple-rule form.
      let conditions = Array.isArray(body.conditions) ? body.conditions : [];
      let actions = Array.isArray(body.actions) ? body.actions : [];
      if (body.cond_field && body.cond_operator) {
        conditions = [{ field: String(body.cond_field), operator: String(body.cond_operator), value: String(body.cond_value || '') }];
      }
      if (body.action_type) {
        const a: Record<string, unknown> = { type: String(body.action_type) };
        if (body.action_type === 'create_task' || body.action_type === 'create_followup_task' || body.action_type === 'create_outreach_draft') {
          a.title = String(body.action_title || `Automation task: {{company_name}}`);
        }
        if (body.action_type === 'update_deal_stage') a.stage = String(body.action_stage || 'Interested');
        actions = [a];
      }
      await createAutomationRule(ws, {
        name: String(body.name || 'Rule'),
        trigger: String(body.trigger || 'lead_created'),
        conditions_json: JSON.stringify(conditions),
        actions_json: JSON.stringify(actions),
        delay_seconds: Number(body.delay_seconds || 0),
        active: body.active !== false,
      });
      return ok({ saved: true });
    },
  },
  {
    method: 'PATCH', path: '/api/automations/:id', perm: 'automations:manage',
    handler: async ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const fields: Record<string, unknown> = {};
      if (body.name !== undefined) fields.name = String(body.name);
      if (body.active !== undefined) fields.active = !!body.active;
      if (body.conditions !== undefined) fields.conditions_json = JSON.stringify(body.conditions);
      if (body.actions !== undefined) fields.actions_json = JSON.stringify(body.actions);
      if (body.delay_seconds !== undefined) fields.delay_seconds = Number(body.delay_seconds);
      if (Object.keys(fields).length) {
        const n = await updateAutomationRule(ws, params.id, { ...fields, updated_at: nowIso() } as never);
        if (!n) throw new ApiError('Rule not found', 404);
      }
      await auditLog(ws, ctx.user.id, body.active !== undefined ? (body.active ? 'resume' : 'pause') : 'update', 'automation_rule', params.id);
      return ok({ id: params.id });
    },
  },
  {
    method: 'POST', path: '/api/automations/sweep', perm: 'automations:manage',
    handler: async ({ ctx }) => {
      await sweepDue(ctx.workspace!.id);
      return ok({ swept: true });
    },
  },

  // ---------- Platform super admin ----------
  {
    method: 'GET', path: '/api/admin/workspaces', superAdmin: true, noBody: true,
    handler: async ({ ctx }) => {
      requireSuperAdmin(ctx);
      return ok(await listAllWorkspaces());
    },
  },
  {
    method: 'POST', path: '/api/admin/workspaces', superAdmin: true,
    handler: async ({ ctx, body }) => {
      const name = String(body.agency_name || '').trim();
      if (!name) throw new ApiError('Agency name is required');
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (await getWorkspaceBySlug(slug)) throw new ApiError('Slug already exists', 409);
      const id = await createWorkspace({
        agency_name: name, slug, plan: String(body.plan || 'starter'), status: 'active',
        timezone: String(body.timezone || 'Europe/London'), currency_default: String(body.currency_default || 'GBP'),
        logo_url: null, email_settings_json: {},
      } as never);
      // default deal stages
      const stages = ['New Prospect', 'Qualified', 'Audit Prepared', 'Contacted', 'Interested', 'Meeting Booked', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'];
      for (const [i, s] of stages.entries()) {
        await createDealStage(id, {
          name: s, position: i,
          probability_default: i * 10, kind: s === 'Won' ? 'won' : s === 'Lost' ? 'lost' : 'open',
        });
      }
      await auditLog(id, ctx.user.id, 'create', 'workspace', id, { name });
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/admin/workspaces/:id', superAdmin: true,
    handler: async ({ ctx, body, params }) => {
      requireSuperAdmin(ctx);
      const w = await getWorkspace(params.id);
      if (!w) throw new ApiError('Workspace not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['plan', 'status', 'agency_name', 'timezone'] as const) {
        if (body[f] !== undefined) fields[f] = String(body[f]);
      }
      const keys = Object.keys(fields);
      if (keys.length) {
        await updateWorkspace(params.id, { ...fields, updated_at: nowIso() } as never);
      }
      await auditLog(params.id, ctx.user.id, 'update', 'workspace', params.id, { fields: keys });
      return ok({ id: params.id });
    },
  },
];
