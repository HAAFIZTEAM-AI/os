import { describe, expect, it } from 'vitest';
import { generateAudit, generateOutreach, aiSystemRule, providerName } from '@/lib/ai';
import { storagePath } from '@/lib/security';

// ------------------------------------------------------------- 5.10 AI draft ---

describe('AI output is draft-only (Part 5.10)', () => {
  it('system rule mandates drafts + manual review label + no invented figures', () => {
    const rule = aiSystemRule();
    expect(rule).toContain('draft');
    expect(rule).toContain('manual review required');
    expect(rule).toMatch(/[Nn]ever invent/);
  });

  it('generated audit is a labelled draft with manual review markers', async () => {
    const out = await generateAudit({ website_url: 'https://acme.example', company_name: 'Acme' });
    expect(out.ai_model).toContain('draft');
    const all = JSON.stringify(out);
    expect(all).toContain('manual review required');
    expect(all).toMatch(/review/i);
  });

  it('never invents metrics — no percentages or guarantees in drafts', async () => {
    const out = await generateAudit({ website_url: 'https://acme.example', company_name: 'Acme', user_notes: 'sells widgets' });
    const all = JSON.stringify(out);
    expect(all).not.toMatch(/\d+%/);
    expect(all).not.toMatch(/guarantee/i);
    expect(out.ai_model).toContain('draft');
  });

  it('outreach drafts are labelled for human review', async () => {
    const out = await generateOutreach({ company_name: 'Acme', contact_name: 'Sara', channel: 'email' } as never);
    const all = JSON.stringify(out);
    expect(all).toMatch(/review|draft/i);
    expect(providerName()).toBeTruthy();
  });
});

// -------------------------------------------------------- 5.9 storage paths ---

describe('storage paths are tenant-scoped (Part 5.9)', () => {
  it('prefixes every object key with the workspace id', () => {
    expect(storagePath('ws-123', 'uploads', 'logo.png')).toBe('ws-123/uploads/logo.png');
  });

  it('rejects traversal segments', () => {
    expect(() => storagePath('ws-123', '../ws-456', 'x.png')).toThrow();
    expect(() => storagePath('ws-123', 'a', '..')).toThrow();
  });

  it('rejects empty workspace ids', () => {
    expect(() => storagePath('', 'a', 'b')).toThrow();
  });
});
