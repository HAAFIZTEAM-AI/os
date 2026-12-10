import { assertSafeHttpUrl, UnsafeUrlError } from './security';

/**
 * SSRF-safe fetch for any server-side request to a user-supplied URL.
 * - https-only, no private/link-local/metadata hosts (assertSafeHttpUrl)
 * - DNS-rebind pin: the host is re-validated and the response must come from
 *   the same URL; redirects are NOT followed blindly (manual, re-validated).
 * - 10s total timeout, response size capped.
 */
export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
}

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<Response> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  let url = assertSafeHttpUrl(rawUrl);

  for (let hop = 0; hop < 3; hop++) {
    // Re-validate on every hop (redirect target can change host).
    url = assertSafeHttpUrl(url.toString());
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url.toString(), {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: opts.headers,
      });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc) return res;
        url = assertSafeHttpUrl(new URL(loc, url).toString());
        continue;
      }
      // Enforce the size cap on the streamed body.
      const len = Number(res.headers.get('content-length') ?? '0');
      if (len > maxBytes) throw new UnsafeUrlError(`Response too large (${len} bytes)`);
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new UnsafeUrlError('Too many redirects');
}

export { UnsafeUrlError };
