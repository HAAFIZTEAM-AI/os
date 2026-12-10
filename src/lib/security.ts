/**
 * Security primitives shared by middleware, handlers and tests.
 * Pure functions — no I/O — so every rule is unit-testable.
 */

// ------------------------------------------------------------------ CSRF ---

/**
 * CSRF origin policy for state-changing requests (CVE-2026-27978 class:
 * `Origin: null` must be rejected). Same-origin requests pass when the Origin
 * (or, for no-Origin cases such as same-origin GET-like clients, the Host)
 * matches. Cross-origin or null origins are rejected for POST/PUT/PATCH/DELETE.
 */
export function isForbiddenOrigin(
  method: string,
  origin: string | null | undefined,
  host: string | null | undefined,
): boolean {
  const m = (method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
  const h = (host || '').toLowerCase();
  if (!origin) {
    // Non-browser clients (no Origin header) rely on the session cookie's
    // SameSite=Lax; browsers always send Origin on cross-origin unsafe methods.
    return false;
  }
  const o = origin.toLowerCase();
  if (o === 'null') return true; // sandboxed frames / data: / file: — reject
  try {
    const u = new URL(origin);
    return u.host !== h;
  } catch {
    return true;
  }
}

// --------------------------------------------------------------- URL SSRF ---

const PRIVATE_HOST_RE =
  /^(127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|localhost$|\[?::1\]?$|\[?fc[0-9a-f]{2}:|\[?fd[0-9a-f]{2}:)/i;

export class UnsafeUrlError extends Error {}

/**
 * SSRF guard: https-only, no private/link-local/metadata hosts, no custom
 * ports outside 443. Call before ANY server-side fetch of a user-supplied URL.
 * (DNS-rebinding pinning + size caps are enforced by safeFetch in net.ts.)
 */
export function assertSafeHttpUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UnsafeUrlError(`Invalid URL: ${raw}`);
  }
  if (u.protocol !== 'https:') throw new UnsafeUrlError(`Only https URLs are allowed (got ${u.protocol})`);
  const host = u.hostname.toLowerCase();
  if (PRIVATE_HOST_RE.test(host) || host === '::1' || host.endsWith('.internal') || host.endsWith('.local')) {
    throw new UnsafeUrlError(`Blocked private/link-local host: ${host}`);
  }
  if (u.port && u.port !== '443') throw new UnsafeUrlError(`Blocked non-standard port: ${u.port}`);
  return u;
}

// ------------------------------------------------------------ XSS / hrefs ---

/** Only allow http(s) hrefs — kills javascript:, data:, vbscript: payloads. */
export function safeHref(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (/^(https?:\/\/)/i.test(v)) return v;
  if (/^[\w.-]+@[\w.-]+\.\w+$/.test(v)) return `mailto:${v}`;
  return null;
}

// ------------------------------------------------------------- log redact ---

const SECRET_KEY_RE = /(password|passwd|pwd|token|secret|apikey|api_key|authorization|cookie|session)/i;

/** Redact values whose KEY looks sensitive before they reach any log line. */
export function redact<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = SECRET_KEY_RE.test(k) ? '[redacted]' : v;
  }
  return out;
}

/** Scan a log line for secret-looking values (used by tests + audit). */
export function leaksSecret(line: string): boolean {
  return /(password|passwd|api[_-]?key|secret|bearer\s+[a-z0-9]|authorization:\s)/i.test(line)
    && !line.includes('[redacted]');
}

// ------------------------------------------------------------ storage paths ---

/** Tenant-scoped object key for any future storage upload (Part 5.9). */
export function storagePath(workspaceId: string, ...parts: string[]): string {
  if (!workspaceId) throw new UnsafeUrlError('storagePath: workspace id required');
  for (const part of [workspaceId, ...parts]) {
    if (part.includes('..') || part.includes('/') && part !== workspaceId && part.includes('..')) {
      throw new UnsafeUrlError(`storagePath: illegal path segment ${part}`);
    }
    if (part.includes('..') || part.startsWith('/')) throw new UnsafeUrlError(`storagePath: illegal path segment ${part}`);
  }
  return [workspaceId, ...parts].join('/');
}
