import { NextRequest, NextResponse } from 'next/server';
import { ApiError, fail, ok, type SessionContext } from './api';
import { getSessionContext } from './auth';
import { can, type Permission } from './rbac';
import { authRoutes } from './handlers/auth';
import { leadRoutes } from './handlers/leads';
import { salesRoutes } from './handlers/sales';
import { growthRoutes } from './handlers/growth';
import { adminRoutes } from './handlers/admin';

/**
 * Central API router. Every /api/* request lands here via the catch-all route.
 * Each route declares its auth + RBAC requirements once.
 */

export interface RouteCtx {
  req: NextRequest;
  ctx: SessionContext;
  params: Record<string, string>;
  body: Record<string, unknown>;
}

export interface RouteDef {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string; // e.g. '/api/leads/:id'
  handler: (c: RouteCtx) => Promise<NextResponse> | NextResponse;
  public?: boolean;
  superAdmin?: boolean;
  perm?: Permission;
  noBody?: boolean;
}

const routes: RouteDef[] = [
  ...authRoutes,
  ...leadRoutes,
  ...salesRoutes,
  ...growthRoutes,
  ...adminRoutes,
];

function match(pattern: string, path: string): Record<string, string> | null {
  const pp = pattern.split('/').filter(Boolean);
  const ap = path.split('/').filter(Boolean);
  if (pp.length !== ap.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < pp.length; i++) {
    if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(ap[i]);
    else if (pp[i] !== ap[i]) return null;
  }
  return params;
}

export async function handleApi(method: string, path: string, req: NextRequest): Promise<NextResponse> {
  try {
    let matched: { def: RouteDef; params: Record<string, string> } | null = null;
    for (const def of routes) {
      if (def.method !== method) continue;
      const params = match(def.path, path);
      if (params) { matched = { def, params }; break; }
    }
    if (!matched) return fail('Not found', 404);

    const { def, params } = matched;
    let body: Record<string, unknown> = {};
    if (!def.noBody && method !== 'GET' && method !== 'DELETE') {
      body = await req.json().catch(() => ({}));
    }

    if (!def.public) {
      const ctx = await getSessionContext();
      if (!ctx || !ctx.workspace) return fail('Not authenticated', 401);
      if (def.superAdmin && ctx.role !== 'super_admin') return fail('Platform admin only', 403);
      if (def.perm && !can(ctx.role, def.perm)) {
        return fail(`Forbidden: ${def.perm} not allowed for role ${ctx.role}`, 403);
      }
      return await def.handler({ req, ctx, params, body });
    }
    return await def.handler({ req, ctx: null as unknown as SessionContext, params, body });
  } catch (e) {
    if (e instanceof ApiError) return fail(e.message, e.status);
    console.error('[api]', e);
    return fail(e instanceof Error ? e.message : 'Internal error', 500);
  }
}

export { ok, fail, ApiError };
