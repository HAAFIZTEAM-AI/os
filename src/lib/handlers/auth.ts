import type { RouteDef } from '../router';
import { ApiError, auditLog, clientIp, ok } from '../api';
import {
  createSession, destroySession, hashPassword, isRateLimited,
  listUserWorkspaces, recordLoginAttempt, resetPassword, setResetToken, verifyPassword,
} from '../auth';
import { get, run } from '../db';
import type { User } from '../types';

export const authRoutes: RouteDef[] = [
  {
    method: 'POST', path: '/api/auth/login', public: true,
    handler: async ({ req, body }) => {
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const ip = clientIp(req);
      if (!email || !password) throw new ApiError('Email and password are required');
      if (isRateLimited(email, ip)) {
        throw new ApiError('Too many failed attempts. Try again in 15 minutes.', 429);
      }
      const user = get<User>('SELECT * FROM users WHERE email = ?', email);
      if (!user || !verifyPassword(password, user.password_hash)) {
        recordLoginAttempt(email, ip);
        throw new ApiError('Invalid email or password', 401);
      }
      if (user.status !== 'active') throw new ApiError('Account disabled', 403);
      recordLoginAttempt(email, ip); // resets nothing but keeps rate-window accounting consistent

      const workspaces = listUserWorkspaces(user.id);
      let workspaceId: string | null = workspaces[0]?.id ?? null;
      if (user.is_super_admin) {
        workspaceId = (get<{ id: string }>('SELECT id FROM workspaces ORDER BY created_at LIMIT 1'))?.id ?? null;
      }
      await createSession(user.id, workspaceId);
      auditLog(workspaceId, user.id, 'login', 'user', user.id, { ip });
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
      const res = setResetToken(email);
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
      if (!resetPassword(token, password)) throw new ApiError('Invalid or expired reset token', 400);
      return ok({ reset: true });
    },
  },
  {
    method: 'POST', path: '/api/auth/switch-workspace',
    handler: ({ ctx, body }) => {
      const wsId = String(body.workspace_id || '');
      if (ctx.role === 'super_admin') {
        const ws = get<{ id: string }>('SELECT id FROM workspaces WHERE id = ?', wsId);
        if (!ws) throw new ApiError('Workspace not found', 404);
      } else {
        const m = get('SELECT id FROM memberships WHERE user_id = ? AND workspace_id = ? AND status = ?', ctx.user.id, wsId, 'active');
        if (!m) throw new ApiError('Not a member of that workspace', 403);
      }
      run('UPDATE sessions SET workspace_id = ? WHERE user_id = ?', wsId, ctx.user.id);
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
