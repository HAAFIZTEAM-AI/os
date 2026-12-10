import { NextRequest, NextResponse } from 'next/server';
import { isForbiddenOrigin } from '@/lib/security';

/**
 * Global request guard:
 * - CSRF: reject state-changing cross-origin or `Origin: null` requests.
 * - Minimal security headers on every response (deeper CSP in next.config.mjs).
 */
export function middleware(req: NextRequest) {
  const method = req.method.toUpperCase();
  if (isForbiddenOrigin(method, req.headers.get('origin'), req.headers.get('host'))) {
    return new NextResponse(JSON.stringify({ ok: false, error: 'Cross-origin request rejected' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const res = NextResponse.next();
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
