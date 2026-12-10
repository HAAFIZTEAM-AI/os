import type { RouteDef } from '../router';
import { ApiError, auditLog, ok, requireSuperAdmin } from '../api';
import { all, get, insert, newId, nowIso, run } from '../db';
import { hashPassword } from '../auth';
import { sweepDue } from '../automation';

export const adminRoutes: RouteDef[] = [
  // ---------- Users & roles (agency) ----------
  {
    method: 'GET', path: '/api/users', perm: 'users:manage', noBody: true,
    handler: ({ ctx }) => {
      const ws = ctx.workspace!.id;
      const users = all(
        `SELECT u.id, u.email, u.name, u.status, m.role, m.created_at AS joined_at
         FROM users u JOIN memberships m ON m.user_id = u.id
         WHERE m.workspace_id = ? ORDER BY m.created_at`, ws,
      );
      return ok(users);
    },
  },
  {
    method: 'POST', path: '/api/users', perm: 'users:manage',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim();
      const role = String(body.role || 'executive');
      if (!email || !name) throw new ApiError('Name and email are required');
      if (!['owner', 'manager', 'executive', 'analyst'].includes(role)) throw new ApiError('Invalid role');
      const existing = get<{ id: string }>('SELECT id FROM users WHERE email = ?', email);
      let userId = existing?.id;
      const tempPassword = String(body.password || `Temp-${Math.random().toString(36).slice(2, 10)}!`);
      if (!userId) {
        userId = newId('usr');
        insert('users', {
          id: userId, email, password_hash: hashPassword(tempPassword), name,
          is_super_admin: 0, status: 'active', reset_token_hash: null, reset_token_expires: null,
          created_at: nowIso(), updated_at: nowIso(),
        });
      }
      const already = get('SELECT id FROM memberships WHERE user_id = ? AND workspace_id = ?', userId, ws);
      if (already) throw new ApiError('User is already a member of this workspace', 409);
      insert('memberships', {
        id: newId('mem'), user_id: userId, workspace_id: ws, role,
        invited_by: ctx.user.id, status: 'active', created_at: nowIso(),
      });
      auditLog(ws, ctx.user.id, 'invite', 'user', userId, { role, email });
      return ok({ id: userId, temp_password: existing ? undefined : tempPassword });
    },
  },
  {
    method: 'PATCH', path: '/api/users/:id', perm: 'users:manage',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const m = get<{ id: string; user_id: string; role: string }>(
        'SELECT * FROM memberships WHERE user_id = ? AND workspace_id = ?', params.id, ws);
      if (!m) throw new ApiError('Membership not found', 404);
      if (body.role !== undefined) {
        const role = String(body.role);
        if (!['owner', 'manager', 'executive', 'analyst'].includes(role)) throw new ApiError('Invalid role');
        run('UPDATE memberships SET role = ? WHERE id = ?', role, m.id);
      }
      if (body.status !== undefined) {
        run('UPDATE memberships SET status = ? WHERE id = ?', String(body.status), m.id);
      }
      if (body.reset_password) {
        run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
          hashPassword(String(body.reset_password)), nowIso(), params.id);
      }
      auditLog(ws, ctx.user.id, 'update', 'user', params.id, { fields: Object.keys(body) });
      return ok({ id: params.id });
    },
  },

  // ---------- Workspace settings ----------
  {
    method: 'PATCH', path: '/api/settings/workspace', perm: 'settings:manage',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const fields: Record<string, unknown> = {};
      for (const f of ['agency_name', 'timezone', 'currency_default', 'logo_url'] as const) {
        if (body[f] !== undefined) fields[f] = body[f] ? String(body[f]) : null;
      }
      if (body.email_settings !== undefined) fields.email_settings_json = JSON.stringify(body.email_settings);
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE workspaces SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=?`,
          ...keys.map((k) => fields[k]), nowIso(), ws);
      }
      auditLog(ws, ctx.user.id, 'update', 'workspace', ws, { fields: keys });
      return ok({ id: ws });
    },
  },
  {
    method: 'POST', path: '/api/settings/ai', perm: 'settings:manage',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      // AI provider keys are server-side only (env vars). This stores non-secret preferences.
      const value = JSON.stringify({
        approval_mode: String(body.approval_mode || 'human'),
        default_template_category: String(body.default_template_category || 'initial_outreach'),
      });
      run(`INSERT INTO settings (workspace_id, key, value) VALUES (?, 'ai', ?)
           ON CONFLICT(workspace_id, key) DO UPDATE SET value = excluded.value`, ws, value);
      auditLog(ws, ctx.user.id, 'update', 'settings', 'ai');
      return ok({ saved: true });
    },
  },

  // ---------- Scoring rules ----------
  {
    method: 'GET', path: '/api/scoring-rules', perm: 'settings:manage', noBody: true,
    handler: ({ ctx }) => ok(all('SELECT * FROM scoring_rules WHERE workspace_id = ? ORDER BY created_at', ctx.workspace!.id)),
  },
  {
    method: 'POST', path: '/api/scoring-rules', perm: 'settings:manage',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const id = newId('scr');
      insert('scoring_rules', {
        id, workspace_id: ws,
        name: String(body.name || 'Rule'),
        field: String(body.field || 'industry'),
        operator: String(body.operator || 'equals'),
        value: String(body.value || ''),
        points: Number(body.points ?? 10),
        active: body.active === false ? 0 : 1,
        created_at: nowIso(), updated_at: nowIso(),
      });
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/scoring-rules/:id', perm: 'settings:manage',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const r = get('SELECT * FROM scoring_rules WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!r) throw new ApiError('Rule not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['name', 'field', 'operator', 'value'] as const) {
        if (body[f] !== undefined) fields[f] = String(body[f]);
      }
      if (body.points !== undefined) fields.points = Number(body.points);
      if (body.active !== undefined) fields.active = body.active ? 1 : 0;
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE scoring_rules SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=? AND workspace_id=?`,
          ...keys.map((k) => fields[k]), nowIso(), params.id, ws);
      }
      return ok({ id: params.id });
    },
  },
  {
    method: 'DELETE', path: '/api/scoring-rules/:id', perm: 'settings:manage',
    handler: ({ ctx, params }) => {
      run('DELETE FROM scoring_rules WHERE id = ? AND workspace_id = ?', params.id, ctx.workspace!.id);
      return ok({ deleted: true });
    },
  },

  // ---------- Automation rules & runs ----------
  {
    method: 'GET', path: '/api/automations', perm: 'automations:manage', noBody: true,
    handler: ({ ctx }) => ok({
      rules: all('SELECT * FROM automation_rules WHERE workspace_id = ? ORDER BY created_at', ctx.workspace!.id),
      runs: all('SELECT * FROM automation_runs WHERE workspace_id = ? ORDER BY started_at DESC LIMIT 50', ctx.workspace!.id),
    }),
  },
  {
    method: 'POST', path: '/api/automations', perm: 'automations:manage',
    handler: ({ ctx, body }) => {
      const ws = ctx.workspace!.id;
      const id = newId('rul');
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
      insert('automation_rules', {
        id, workspace_id: ws,
        name: String(body.name || 'Rule'),
        trigger: String(body.trigger || 'lead_created'),
        conditions_json: JSON.stringify(conditions),
        actions_json: JSON.stringify(actions),
        delay_seconds: Number(body.delay_seconds || 0),
        active: body.active === false ? 0 : 1,
        created_at: nowIso(), updated_at: nowIso(),
      });
      auditLog(ws, ctx.user.id, 'create', 'automation_rule', id);
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/automations/:id', perm: 'automations:manage',
    handler: ({ ctx, body, params }) => {
      const ws = ctx.workspace!.id;
      const r = get('SELECT * FROM automation_rules WHERE id = ? AND workspace_id = ?', params.id, ws);
      if (!r) throw new ApiError('Rule not found', 404);
      const fields: Record<string, unknown> = {};
      if (body.name !== undefined) fields.name = String(body.name);
      if (body.active !== undefined) fields.active = body.active ? 1 : 0;
      if (body.conditions !== undefined) fields.conditions_json = JSON.stringify(body.conditions);
      if (body.actions !== undefined) fields.actions_json = JSON.stringify(body.actions);
      if (body.delay_seconds !== undefined) fields.delay_seconds = Number(body.delay_seconds);
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE automation_rules SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=? AND workspace_id=?`,
          ...keys.map((k) => fields[k]), nowIso(), params.id, ws);
      }
      auditLog(ws, ctx.user.id, body.active !== undefined ? (body.active ? 'resume' : 'pause') : 'update', 'automation_rule', params.id);
      return ok({ id: params.id });
    },
  },
  {
    method: 'POST', path: '/api/automations/sweep', perm: 'automations:manage',
    handler: ({ ctx }) => {
      sweepDue(ctx.workspace!.id);
      return ok({ swept: true });
    },
  },

  // ---------- Platform super admin ----------
  {
    method: 'GET', path: '/api/admin/workspaces', superAdmin: true, noBody: true,
    handler: ({ ctx }) => {
      requireSuperAdmin(ctx);
      return ok(all(
        `SELECT w.*, (SELECT COUNT(*) FROM memberships m WHERE m.workspace_id = w.id) AS member_count,
                (SELECT COUNT(*) FROM leads l WHERE l.workspace_id = w.id) AS lead_count
         FROM workspaces w ORDER BY w.created_at`,
      ));
    },
  },
  {
    method: 'POST', path: '/api/admin/workspaces', superAdmin: true,
    handler: ({ ctx, body }) => {
      const id = newId('ws');
      const name = String(body.agency_name || '').trim();
      if (!name) throw new ApiError('Agency name is required');
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (get('SELECT id FROM workspaces WHERE slug = ?', slug)) throw new ApiError('Slug already exists', 409);
      insert('workspaces', {
        id, agency_name: name, slug, plan: String(body.plan || 'starter'), status: 'active',
        timezone: String(body.timezone || 'Europe/London'), currency_default: String(body.currency_default || 'GBP'),
        logo_url: null, email_settings_json: '{}', created_at: nowIso(), updated_at: nowIso(),
      });
      // default deal stages
      const stages = ['New Prospect', 'Qualified', 'Audit Prepared', 'Contacted', 'Interested', 'Meeting Booked', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'];
      stages.forEach((s, i) => {
        insert('deal_stages', {
          id: newId('stg'), workspace_id: id, name: s, position: i,
          probability_default: i * 10, kind: s === 'Won' ? 'won' : s === 'Lost' ? 'lost' : 'open',
        });
      });
      auditLog(id, ctx.user.id, 'create', 'workspace', id, { name });
      return ok({ id });
    },
  },
  {
    method: 'PATCH', path: '/api/admin/workspaces/:id', superAdmin: true,
    handler: ({ ctx, body, params }) => {
      requireSuperAdmin(ctx);
      const w = get('SELECT * FROM workspaces WHERE id = ?', params.id);
      if (!w) throw new ApiError('Workspace not found', 404);
      const fields: Record<string, unknown> = {};
      for (const f of ['plan', 'status', 'agency_name', 'timezone'] as const) {
        if (body[f] !== undefined) fields[f] = String(body[f]);
      }
      const keys = Object.keys(fields);
      if (keys.length) {
        run(`UPDATE workspaces SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=?`,
          ...keys.map((k) => fields[k]), nowIso(), params.id);
      }
      auditLog(params.id, ctx.user.id, 'update', 'workspace', params.id, { fields: keys });
      return ok({ id: params.id });
    },
  },
];
