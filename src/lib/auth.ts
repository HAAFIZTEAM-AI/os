import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import {
  countLoginAttempts, createSessionRecord, deleteSessionRecord, deleteSessionsByUser,
  getMembership, getSessionRecord, getUserByEmail, getUserById, getWorkspace,
  nowIso, recordLoginAttempt as recordAttempt, updateUser,
} from './data';
import type { Membership, User, Workspace } from './types';

/**
 * Authentication & session handling.
 * - Passwords: scrypt-hashed (never stored in plain text).
 * - Sessions: opaque token in an httpOnly cookie; only the SHA-256 hash is stored in DB,
 *   so sessions can be revoked and a DB leak does not leak usable tokens.
 * - Login rate limiting: max 5 failed attempts per email+IP in 15 minutes.
 */

export const SESSION_COOKIE = 'salesos_session';
const SESSION_DAYS = 7;
const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MIN = 15;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

export function sha256(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex');
}

const RATE_WINDOW_MS = 15 * 60_000;
const RATE_MAX = 5;

export async function recordLoginAttempt(email: string, ip: string): Promise<void> {
  const key = `${email.toLowerCase()}|${ip}`;
  const now = Date.now();
  const win = (memWindow.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  win.push(now);
  memWindow.set(key, win);
  try {
    await recordAttempt(email, ip); // durable audit row (best effort)
  } catch {
    /* attempts table unavailable — memory window still enforced */
  }
}

// In-memory fallback window so rate limiting still holds if the attempts
// table is unreachable (defence in depth; per-process, best effort).
const memWindow = new Map<string, number[]>();

export async function isRateLimited(email: string, ip: string): Promise<boolean> {
  const key = `${email.toLowerCase()}|${ip}`;
  const now = Date.now();
  const win = (memWindow.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  memWindow.set(key, win);
  if (win.length >= RATE_MAX) return true;
  try {
    const since = new Date(now - RATE_WINDOW_MS).toISOString();
    const n = await countLoginAttempts(email.toLowerCase(), ip, since);
    return n + win.length >= RATE_MAX;
  } catch {
    return false; // DB counter unavailable; memory window already enforced above
  }
}

export async function createSession(userId: string, workspaceId: string | null): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();
  await createSessionRecord(sha256(token), userId, workspaceId, expires);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
  return token;
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSessionRecord(sha256(token));
  jar.delete(SESSION_COOKIE);
}

export interface SessionContext {
  user: User;
  workspace: Workspace | null;
  membership: Membership | null;
  role: string; // effective role: super_admin or membership role
}

export async function getSessionContext(): Promise<SessionContext | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const sess = await getSessionRecord(sha256(token));
  if (!sess || new Date(sess.expires_at) < new Date()) return null;
  const userRow = await getUserById(sess.user_id);
  if (!userRow || userRow.status !== 'active') return null;
  const user = userRow as unknown as User;

  if (user.is_super_admin) {
    const wsRow = sess.workspace_id ? await getWorkspace(sess.workspace_id) : undefined;
    return { user, workspace: (wsRow ?? null) as Workspace | null, membership: null, role: 'super_admin' };
  }

  // Membership for the session workspace, or the user's first active membership.
  let membership = sess.workspace_id ? await getMembership(sess.workspace_id, user.id) : undefined;
  if (!membership || membership.status !== 'active') {
    const wsList = await listUserWorkspaces(user.id);
    const first = wsList[0];
    membership = first ? await getMembership(first.id, user.id) : undefined;
  }
  if (!membership || membership.status !== 'active') return null;
  const workspace = await getWorkspace(membership.workspace_id);
  if (!workspace || workspace.status !== 'active') return null;
  return { user, workspace: workspace as unknown as Workspace, membership: membership as unknown as Membership, role: membership.role };
}

export async function setResetToken(email: string): Promise<{ token: string; user: User } | null> {
  const user = await getUserByEmail(email.toLowerCase());
  if (!user || user.status !== 'active') return null;
  const token = crypto.randomBytes(24).toString('hex');
  await updateUser(user.id, {
    reset_token_hash: sha256(token),
    reset_token_expires: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
    updated_at: nowIso(),
  });
  return { token, user: user as unknown as User };
}

export async function resetPassword(token: string, newPassword: string): Promise<boolean> {
  const safe = sha256(token);
  // Find the user by reset token hash (server-side lookup, not user input scoping).
  const { supabase } = await import('./supabase');
  const { data } = await supabase().from('users').select('*').eq('reset_token_hash', safe).limit(1);
  const user = data?.[0] as unknown as User | undefined;
  if (!user || !user.reset_token_expires || new Date(user.reset_token_expires) < new Date()) return false;
  await updateUser(user.id, {
    password_hash: hashPassword(newPassword),
    reset_token_hash: null as unknown as string,
    reset_token_expires: null as unknown as string,
    updated_at: nowIso(),
  });
  await deleteSessionsByUser(user.id);
  return true;
}

export async function listUserWorkspaces(userId: string): Promise<Array<Workspace & { role: string }>> {
  const { listUserWorkspaces: list } = await import('./data');
  return (await list(userId)) as unknown as Array<Workspace & { role: string }>;
}
