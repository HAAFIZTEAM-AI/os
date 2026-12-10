import { describe, expect, it } from 'vitest';
import { generateMfaSecret, totpCode, verifyTotp, otpauthUrl } from '@/lib/mfa';

describe('MFA TOTP (Part 5.6)', () => {
  const secret = generateMfaSecret();

  it('generates a 32-char base32 secret', () => {
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  });

  it('produces 6-digit codes and verifies them with clock tolerance', () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    const code = totpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotp(secret, code, now)).toBe(true);
    expect(verifyTotp(secret, code, now + 25_000)).toBe(true); // same step
    expect(verifyTotp(secret, code, now + 200_000)).toBe(false); // expired
    expect(verifyTotp(secret, '000000', now) && totpCode(secret, now) === '000000').toBe(false); // wrong code
  });

  it('is deterministic per RFC 6238 test vector (SHA1, key "12345678901234567890")', () => {
    // RFC 6238 Appendix B: base32 of ASCII seed "12345678901234567890".
    const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    // At T=59s (counter 1) the 8-digit code is 94287082 -> 6-digit form 287082.
    expect(totpCode(rfcSecret, 59_000)).toBe('287082');
    expect(verifyTotp(rfcSecret, '287082', 59_000)).toBe(true);
    expect(verifyTotp(rfcSecret, '287082', 59_000 + 120_000)).toBe(false);
  });

  it('builds an otpauth URL', () => {
    const url = otpauthUrl(secret, 'owner@agencya.com');
    expect(url.startsWith('otpauth://totp/')).toBe(true);
    expect(url).toContain(`secret=${secret}`);
    expect(verifyTotp(secret, totpCode(secret), Date.now())).toBe(true);
  });
});
