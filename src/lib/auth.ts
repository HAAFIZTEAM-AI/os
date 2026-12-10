import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { all, get, newId, nowIso, run } from './db';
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

export function recordLoginAttempt(email: string, ip: string): void {
  run('INSERT INTO login_attempts (email, ip, ts) VALUES (?, ?, ?)', email.toLowerCase(), ip, nowIso());
  // Keep the table small.
  run("DELETE FROM login_attempts WHERE ts < ?", new Date(Date.now() - 24 * 3600 * 1000).toISOString());
}

export function isRateLimited(email: string, ip: string): boolean {
  const since = new Date(Date.now() - ATTEMPT_WINDOW_MIN * 60 * 1000).toISOString();
  const r = get<{ n: number }>(
    'SELECT COUNT(*) AS n FROM login_attempts WHERE email = ? AND ip = ? AND ts > ?',
    email.toLowerCase(), ip, since,
  );
  return (r?.n ?? 0) >= MAX_FAILED_ATTEMPTS;
}

export async function createSession(userId: string, workspaceId: string | null): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();
  run(
    'INSERT INTO sessions (id, user_id, workspace_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    sha256(token), userId, workspaceId, expires, nowIso(),
  );
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
  return token;
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) run('DELETE FROM sessions WHERE id = ?', sha256(token));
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
  const sess = get<{ user_id: string; workspace_id: string | null; expires_at: string }>(
    'SELECT user_id, workspace_id, expires_at FROM sessions WHERE id = ?', sha256(token),
  );
  if (!sess || new Date(sess.expires_at) < new Date()) return null;
  const user = get<User>('SELECT * FROM users WHERE id = ? AND status = ?', sess.user_id, 'active');
  if (!user) return null;

  if (user.is_super_admin) {
    const workspace = sess.workspace_id ? get<Workspace>('SELECT * FROM workspaces WHERE id = ?', sess.workspace_id) : null;
    return { user, workspace: workspace ?? null, membership: null, role: 'super_admin' };
  }

  const membership = get<Membership>(
    `SELECT * FROM memberships WHERE user_id = ? AND status = 'active'
     AND workspace_id = COALESCE(?, (SELECT workspace_id FROM memberships WHERE user_id = ? AND status = 'active' LIMIT 1))`,
    user.id, sess.workspace_id, user.id,
  );
  if (!membership) return null;
  const workspace = get<Workspace>('SELECT * FROM workspaces WHERE id = ?', membership.workspace_id);
  if (!workspace || workspace.status !== 'active') return null;
  return { user, workspace: workspace ?? null, membership, role: membership.role };
}

export function setResetToken(email: string): { token: string; user: User } | null {
  const user = get<User>('SELECT * FROM users WHERE email = ? AND status = ?', email.toLowerCase(), 'active');
  if (!user) return null;
  const token = crypto.randomBytes(24).toString('hex');
  run(
    'UPDATE users SET reset_token_hash = ?, reset_token_expires = ?, updated_at = ? WHERE id = ?',
    sha256(token), new Date(Date.now() + 2 * 3600 * 1000).toISOString(), nowIso(), user.id,
  );
  return { token, user };
}

export function resetPassword(token: string, newPassword: string): boolean {
  const user = get<User>('SELECT * FROM users WHERE reset_token_hash = ?', sha256(token));
  if (!user || !user.reset_token_expires || new Date(user.reset_token_expires) < new Date()) return false;
  run(
    'UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL, updated_at = ? WHERE id = ?',
    hashPassword(newPassword), nowIso(), user.id,
  );
  run('DELETE FROM sessions WHERE user_id = ?', user.id);
  return true;
}

export function listUserWorkspaces(userId: string): (Workspace & { role: string })[] {
  return all<Workspace & { role: string }>(
    `SELECT w.*, m.role FROM workspaces w JOIN memberships m ON m.workspace_id = w.id
     WHERE m.user_id = ? AND m.status = 'active' AND w.status = 'active'`,
    userId,
  );
}
