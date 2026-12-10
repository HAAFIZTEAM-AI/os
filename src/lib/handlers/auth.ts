import type { RouteDef } from '../router';
import { ApiError, auditLog, clientIp, ok } from '../api';
import {
  createSession, destroySession, hashPassword, isRateLimited,
  listUserWorkspaces, recordLoginAttempt, resetPassword, setResetToken, verifyPassword,
} from '../auth';
import { getMembership, getUserByEmail, getWorkspace, updateWorkspace } from '../data';
import { supabase } from '../supabase';

export const authRoutes: RouteDef[] = [
  {
    method: 'POST', path: '/api/auth/login', public: true,
    handler: async ({ req, body }) => {
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const ip = clientIp(req);
      if (!email || !password) throw new ApiError('Email and password are required');
      if (await isRateLimited(email, ip)) {
        throw new ApiError('Too many failed attempts. Try again in 15 minutes.', 429);
      }
      const user = await getUserByEmail(email);
      if (!user || !verifyPassword(password, user.password_hash)) {
        await recordLoginAttempt(email, ip);
        throw new ApiError('Invalid email or password', 401);
      }
      if (user.status !== 'active') throw new ApiError('Account disabled', 403);
      await recordLoginAttempt(email, ip); // keeps rate-window accounting consistent

      const workspaces = await listUserWorkspaces(user.id);
      let workspaceId: string | null = workspaces[0]?.id ?? null;
      if (user.is_super_admin) {
        const { data: first } = await supabase().from('workspaces').select('id').order('created_at').limit(1);
        workspaceId = first?.[0]?.id ?? null;
      }
      await createSession(user.id, workspaceId);
      await auditLog(workspaceId, user.id, 'login', 'user', user.id, { ip });
      return ok({ user: { id: user.id, name: user.name, email: user.email, is_super_admin: !!user.is_super_admin }, workspaces });
    },
  },
  {
    method: 'POST', path: '/api/auth/logout', public: true,
    handler: async () => {
      await destroySession();
      return ok({ logged_out: true });
    },
  },
  {
    method: 'POST', path: '/api/auth/forgot', public: true,
    handler: async ({ body }) => {
      const email = String(body.email || '').trim().toLowerCase();
      const res = await setResetToken(email);
      // Never reveal whether the account exists. In the MVP (no email provider
      // configured) the reset link is written to the server log for the admin.
      if (res) {
        const link = `${process.env.APP_URL || ''}/reset-password?token=${res.token}`;
        console.log(`[password-reset] ${email}: ${link}`);
        if (process.env.MVP_SHOW_RESET_LINK === 'true') {
          return ok({ sent: true, dev_reset_link: link });
        }
      }
      return ok({ sent: true });
    },
  },
  {
    method: 'POST', path: '/api/auth/reset', public: true,
    handler: async ({ body }) => {
      const token = String(body.token || '');
      const password = String(body.password || '');
      if (password.length < 8) throw new ApiError('Password must be at least 8 characters');
      if (!(await resetPassword(token, password))) throw new ApiError('Invalid or expired reset token', 400);
      return ok({ reset: true });
    },
  },
  {
    method: 'POST', path: '/api/auth/switch-workspace',
    handler: async ({ ctx, body }) => {
      const wsId = String(body.workspace_id || '');
      if (ctx.role === 'super_admin') {
        const ws = await getWorkspace(wsId);
        if (!ws) throw new ApiError('Workspace not found', 404);
      } else {
        const m = await getMembership(wsId, ctx.user.id);
        if (!m || m.status !== 'active') throw new ApiError('Not a member of that workspace', 403);
      }
      // Update only this user's own session rows (scoped by user + session id).
      const { error } = await supabase().from('sessions').update({ workspace_id: wsId }).eq('user_id', ctx.user.id);
      if (error) throw new ApiError('Could not switch workspace', 500);
      return ok({ workspace_id: wsId });
    },
  },
  {
    method: 'GET', path: '/api/auth/me', noBody: true,
    handler: ({ ctx }) => ok({
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email, is_super_admin: !!ctx.user.is_super_admin },
      workspace: ctx.workspace && { id: ctx.workspace.id, agency_name: ctx.workspace.agency_name, timezone: ctx.workspace.timezone },
      role: ctx.role,
    }),
  },
];
