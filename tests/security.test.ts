import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';

import { isForbiddenOrigin, assertSafeHttpUrl, safeHref, redact, leaksSecret, UnsafeUrlError } from '@/lib/security';
import { safeFetch } from '@/lib/net';

// ---------------------------------------------------------------- 5.3 CSRF ---

describe('CSRF: Origin policy (CVE-2026-27978 class)', () => {
  it("rejects Origin: null on state-changing methods", () => {
    expect(isForbiddenOrigin('POST', 'null', 'app.example.com')).toBe(true);
    expect(isForbiddenOrigin('PATCH', 'null', 'app.example.com')).toBe(true);
    expect(isForbiddenOrigin('DELETE', 'null', 'app.example.com')).toBe(true);
    expect(isForbiddenOrigin('PUT', 'null', 'app.example.com')).toBe(true);
  });

  it('rejects cross-origin requests', () => {
    expect(isForbiddenOrigin('POST', 'https://evil.example', 'app.example.com')).toBe(true);
  });

  it('allows same-origin requests and safe methods', () => {
    expect(isForbiddenOrigin('POST', 'https://app.example.com', 'app.example.com')).toBe(false);
    expect(isForbiddenOrigin('GET', 'https://evil.example', 'app.example.com')).toBe(false);
  });

  it('rejects garbage origins', () => {
    expect(isForbiddenOrigin('POST', 'not-a-url', 'app.example.com')).toBe(true);
  });
});

// ---------------------------------------------------------------- 5.4 SSRF ---

describe('SSRF guard', () => {
  it.each([
    'http://169.254.169.254/latest/meta-data/',
    'https://169.254.169.254/latest/meta-data/',
    'http://localhost:5432/',
    'https://localhost:5432/',
    'https://127.0.0.1:22/',
    'https://10.0.0.5/admin',
    'https://192.168.1.1/router',
    'https://172.16.0.1/',
    'https://[::1]/',
    'https://metadata.google.internal/computeMetadata/v1/',
  ])('rejects %s', async (u) => {
    expect(() => assertSafeHttpUrl(u)).toThrow(UnsafeUrlError);
    await expect(safeFetch(u)).rejects.toThrow(UnsafeUrlError);
  });

  it('rejects non-https schemes', () => {
    expect(() => assertSafeHttpUrl('ftp://example.com/x')).toThrow(UnsafeUrlError);
    expect(() => assertSafeHttpUrl('file:///etc/passwd')).toThrow(UnsafeUrlError);
    expect(() => assertSafeHttpUrl('gopher://example.com/')).toThrow(UnsafeUrlError);
  });

  it('rejects non-standard ports', () => {
    expect(() => assertSafeHttpUrl('https://example.com:8443/x')).toThrow(UnsafeUrlError);
  });

  it('allows a public https URL', () => {
    const u = assertSafeHttpUrl('https://example.com/audit');
    expect(u.hostname).toBe('example.com');
  });
});

// ---------------------------------------------------------------- 5.2 XSS ---

describe('XSS: React escaping and href sanitization', () => {
  const payloads = [
    '<img src=x onerror=alert(1)>',
    'javascript:alert(document.cookie)',
    '</script><script>alert(1)</script>',
  ];

  it.each(payloads)('renders %s as inert text (React escaping)', (p) => {
    const html = renderToStaticMarkup(createElement('div', { 'data-x': p }, p));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    if (p.includes('<')) expect(html).toContain('&lt;');
    // The payload must be present only as text content, never as markup.
    expect(html).toContain(p.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'));
  });

  it('neutralizes javascript:/data: hrefs', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeHref('vbscript:msgbox(1)')).toBeNull();
    expect(safeHref('https://example.com')).toBe('https://example.com');
    expect(safeHref('http://example.com')).toBe('http://example.com');
  });
});

// ------------------------------------------------------------ 5.7 log redact ---

describe('log redaction', () => {
  it('redacts sensitive keys', () => {
    const r = redact({ email: 'a@b.c', password: 'p', api_key: 'k', token: 't', name: 'n' });
    expect(r.password).toBe('[redacted]');
    expect(r.api_key).toBe('[redacted]');
    expect(r.token).toBe('[redacted]');
    expect(r.name).toBe('n');
    expect(r.email).toBe('a@b.c');
  });

  it('detects secret leaks in log lines', () => {
    expect(leaksSecret('login ok user=a@b.c')).toBe(false);
    expect(leaksSecret('password=hunter2')).toBe(true);
    expect(leaksSecret('Authorization: Bearer abc')).toBe(true);
    expect(leaksSecret('password=[redacted]')).toBe(false);
  });
});

// ------------------------------------------------------------- 5.6 rate limit ---

describe('login rate limiting (5 per 15 min)', () => {
  it('throws 429 on the 6th failure window hit', async () => {
    vi.resetModules();
    const counts = { n: 0 };
    vi.doMock('@/lib/data', async (importOriginal) => ({
      ...(await importOriginal<object>()),
      countLoginAttempts: async () => counts.n,
      getUserByEmail: async () => undefined,
      recordLoginAttempt: async () => {},
    }));
    const { authRoutes } = await import('@/lib/handlers/auth');
    const login = authRoutes.find((r) => r.path === '/api/auth/login')!;
    counts.n = 5;
    let err: unknown;
    try {
      await (login.handler as (a: unknown) => Promise<unknown>)({
        req: { headers: new Map([['x-forwarded-for', '1.2.3.4']]) },
        body: { email: 'x@y.z', password: 'wrong' },
      });
    } catch (e) {
      err = e;
    }
    expect((err as { status?: number }).status).toBe(429);
    vi.doUnmock('@/lib/data');
  });
});

// ---------------------------------------------------------------- 5.1 IDOR ---

describe('IDOR: forged cross-tenant ids are invisible', () => {
  it('patching a lead id from another workspace returns 404', async () => {
    vi.resetModules();
    vi.doMock('@/lib/data', async (importOriginal) => ({
      ...(await importOriginal<object>()),
      // Simulate the real scoped query: a lead from Org A is NOT visible from Org B.
      getLead: async (wsId: string, id: string) => (wsId === 'ws-B' && id === 'lead-from-A' ? undefined : { id }),
    }));
    const { leadRoutes } = await import('@/lib/handlers/leads');
    const patch = leadRoutes.find((r) => r.path === '/api/leads/:id')!;
    let err: unknown;
    try {
      await (patch.handler as (a: unknown) => Promise<unknown>)({
        ctx: { workspace: { id: 'ws-B' }, user: { id: 'u1' }, role: 'owner' },
        body: { company_name: 'stolen' },
        params: { id: 'lead-from-A' },
      });
    } catch (e) {
      err = e;
    }
    expect((err as { status?: number }).status).toBe(404);
    vi.doUnmock('@/lib/data');
  });
});
