import { NextRequest, NextResponse } from 'next/server';
import { getSessionContext, SESSION_COOKIE, sha256, type SessionContext } from './auth';
import { can, type Permission } from './rbac';
import { insert, newId, nowIso } from './db';

/** Small helpers shared by all API route handlers. */

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function ok(data: unknown, status = 200): NextResponse {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(message: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function readBody<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ApiError('Invalid JSON body', 400);
  }
}

export function clientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
}

export function requireCtx(): SessionContext {
  const ctx = getSessionContext();
  if (!ctx || !ctx.workspace) throw new ApiError('Not authenticated', 401);
  return ctx;
}

export function requirePerm(ctx: SessionContext, perm: Permission): void {
  if (!can(ctx.role, perm)) throw new ApiError(`Forbidden: ${perm} not allowed for role ${ctx.role}`, 403);
}

export function requireSuperAdmin(ctx: SessionContext): void {
  if (ctx.role !== 'super_admin') throw new ApiError('Platform admin only', 403);
}

/** Write an audit log entry (compliance trail). */
export function auditLog(
  workspaceId: string | null, userId: string | null, action: string,
  entity: string, entityId: string | null, detail: Record<string, unknown> = {},
): void {
  insert('audit_logs', {
    id: newId('log'), workspace_id: workspaceId, user_id: userId,
    action, entity, entity_id: entityId, detail_json: JSON.stringify(detail), timestamp: nowIso(),
  });
}

export function notify(workspaceId: string, userId: string, message: string, link?: string): void {
  insert('notifications', {
    id: newId('ntf'), workspace_id: workspaceId, user_id: userId,
    message, link: link ?? null, read: 0, created_at: nowIso(),
  });
}

export { getSessionContext, SESSION_COOKIE, sha256 };
export type { SessionContext };
