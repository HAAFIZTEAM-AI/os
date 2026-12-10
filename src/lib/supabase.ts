import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Server-side Supabase client (service-role).
 *
 * SECURITY MODEL:
 * - This client BYPASSES Row Level Security (service_role key). It is therefore
 *   only ever used inside the Next.js server (route handlers / server
 *   components), NEVER shipped to the browser.
 * - Because RLS is bypassed, EVERY query built on top of this client MUST scope
 *   by workspace_id taken from the verified session (see getSessionContext in
 *   lib/auth.ts) — never from user input. The Postgres RLS policies in
 *   supabase/migrations/20261210000002_rls_policies.sql are the verified
 *   backstop for clients that connect with the anon/authenticated keys.
 * - The service-role key lives only in .env.local (gitignored) / CI secrets.
 */

declare global {
  // eslint-disable-next-line no-var
  var __salesos_supabase: SupabaseClient | undefined;
}

export function supabase(): SupabaseClient {
  if (globalThis.__salesos_supabase) return globalThis.__salesos_supabase;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SECRET_KEY. Copy .env.example to .env.local ' +
        'and set the Supabase project URL and service-role (secret) key. ' +
        'Never commit these values to git.',
    );
  }
  globalThis.__salesos_supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return globalThis.__salesos_supabase;
}

/** Throw a readable error when a supabase-js call fails. */
export function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(`supabase: ${res.error.message}`);
  return res.data as T;
}
