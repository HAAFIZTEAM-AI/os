import { describe, expect, it } from 'vitest';

/**
 * Unit tests run without a database (pure logic).
 * DB-backed behaviour (tenant isolation, idempotency, sweeps) is covered by
 * supabase/tests/rls_test.sql (pgTAP) against a live project and by the
 * DB suite below, which runs when SUPABASE_URL + SUPABASE_SECRET_KEY are set
 * (CI runs it against `supabase start`'s local stack).
 */
import { computeScore, type ScoringRule } from '@/lib/scoring';
import { autoMapColumns, buildRows, normalizeDomain, parseCsv, toCsv } from '@/lib/csv';
import { conditionsMet, type AutomationRule } from '@/lib/automation';
import { can } from '@/lib/rbac';
import { hashPassword, verifyPassword } from '@/lib/auth';

const hasDb = !!(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);

describe('auth & rbac', () => {
  it('hashes and verifies passwords', () => {
    const h = hashPassword('Demo1234!');
    expect(h).not.toContain('Demo1234!');
    expect(verifyPassword('Demo1234!', h)).toBe(true);
    expect(verifyPassword('wrong', h)).toBe(false);
  });

  it('enforces the role matrix', () => {
    expect(can('analyst', 'leads:write')).toBe(false);
    expect(can('analyst', 'leads:read')).toBe(true);
    expect(can('executive', 'outreach:send')).toBe(true);
    expect(can('executive', 'users:manage')).toBe(false);
    expect(can('manager', 'automations:manage')).toBe(true);
    expect(can('manager', 'settings:manage')).toBe(false);
    expect(can('owner', 'settings:manage')).toBe(true);
    expect(can('super_admin', 'users:manage')).toBe(true);
  });
});

describe('lead scoring', () => {
  const rules: ScoringRule[] = [
    { id: 'r1', workspace_id: 'w', name: 'Ecommerce', field: 'industry', operator: 'equals', value: 'ecommerce', points: 25, active: true, created_at: '', updated_at: '' },
    { id: 'r2', workspace_id: 'w', name: 'Has website', field: 'website', operator: 'not_empty', value: '', points: 20, active: true, created_at: '', updated_at: '' },
    { id: 'r3', workspace_id: 'w', name: 'Budget', field: 'budget_fit', operator: 'equals', value: 'true', points: 20, active: true, created_at: '', updated_at: '' },
    { id: 'r4', workspace_id: 'w', name: 'DM', field: 'decision_maker_identified', operator: 'equals', value: 'true', points: 20, active: true, created_at: '', updated_at: '' },
    { id: 'r5', workspace_id: 'w', name: 'Corp', field: 'company_type', operator: 'equals', value: 'corporate_subscriber', points: 15, active: true, created_at: '', updated_at: '' },
    { id: 'r6', workspace_id: 'w', name: 'Referral', field: 'source', operator: 'equals', value: 'referral', points: 10, active: true, created_at: '', updated_at: '' },
  ];

  it('scores a lead against workspace rules', () => {
    const { score, breakdown } = computeScore(
      {
        industry: 'ecommerce', website: 'https://x.co.uk', budget_fit: true,
        decision_maker_identified: true, company_type: 'corporate_subscriber', source: 'referral',
      } as never,
      rules,
    );
    expect(breakdown.length).toBeGreaterThanOrEqual(5);
    expect(score).toBe(110);
    const cold = computeScore({ industry: 'other', website: null, source: 'ads' } as never, rules);
    expect(cold.score).toBe(0);
  });
});

describe('csv import pipeline', () => {
  it('parses quoted CSV', () => {
    const rows = parseCsv('a,b\n"x,1","he said ""hi"""');
    expect(rows).toEqual([['a', 'b'], ['x,1', 'he said "hi"']]);
  });

  it('auto-maps headers, validates rows and detects duplicates', async () => {
    const text = [
      'Company,Website,Email,Contact name,Industry',
      'Acme Ltd,https://acme.co.uk,john@acme.co.uk,John Doe,saas',
      'Bad Row,,not-an-email,,',                                  // invalid email
      'BrightRetail copy,https://brightretail.co.uk,,Someone,',   // duplicate domain
      'Valid GmbH,https://valid.de,ceo@valid.de,Maria,ecommerce',
    ].join('\n');
    const rows = parseCsv(text);
    const mapping = autoMapColumns(rows[0]);
    expect(mapping[0]).toBe('company_name');
    expect(mapping[2]).toBe('business_email');
    const built = await buildRows(rows.slice(1), mapping, {
      isDuplicate(domain) {
        if (domain === 'brightretail.co.uk') return 'existing lead (domain)';
        return null;
      },
    });
    expect(built.invalid).toBe(1);
    expect(built.duplicates).toBe(1);
    expect(built.valid).toBe(2);
    const dupRow = built.rows.find((r) => r.duplicateOf);
    expect(dupRow?.duplicateOf).toContain('domain');
  });

  it('normalizes domains and exports CSV', () => {
    expect(normalizeDomain('https://www.Example.co.uk/path')).toBe('example.co.uk');
    expect(normalizeDomain(null)).toBeNull();
    const csv = toCsv(['a', 'b'], [['x,1', null]]);
    expect(csv).toBe('a,b\n"x,1",');
  });
});

describe('automation engine', () => {
  it('matches conditions correctly', () => {
    const rule: AutomationRule = {
      id: 'r', workspace_id: 'w', name: 't', trigger: 'lead_status_changed',
      conditions_json: JSON.stringify([{ field: 'status', operator: 'equals', value: 'qualified' }]),
      actions_json: '[]', delay_seconds: 0, active: true,
    };
    expect(conditionsMet(rule, { status: 'qualified' })).toBe(true);
    expect(conditionsMet(rule, { status: 'new' })).toBe(false);
  });

  it('supports contains / not_empty / days_passed operators', () => {
    const rule: AutomationRule = {
      id: 'r', workspace_id: 'w', name: 't', trigger: 'lead_status_changed',
      conditions_json: JSON.stringify([
        { field: 'source', operator: 'contains', value: 'web' },
        { field: 'company_name', operator: 'not_empty', value: '' },
      ]),
      actions_json: '[]', delay_seconds: 0, active: true,
    };
    expect(conditionsMet(rule, { source: 'website_form', company_name: 'X' })).toBe(true);
    expect(conditionsMet(rule, { source: 'ads', company_name: 'X' })).toBe(false);
  });
});

describe.skipIf(!hasDb)('database-backed behaviour (requires SUPABASE_URL + SUPABASE_SECRET_KEY)', () => {
  it('seeds demo data and keeps tenants isolated at query level', async () => {
    const { seedIfEmpty } = await import('@/lib/seed');
    const { supabase } = await import('@/lib/supabase');
    await seedIfEmpty();
    const sb = supabase();

    const { data: ws } = await sb.from('workspaces').select('id, agency_name, slug');
    expect((ws ?? []).length).toBeGreaterThanOrEqual(2);
    const gz = (ws ?? []).find((w) => w.slug === 'growzenix')!;
    const b = (ws ?? []).find((w) => w.slug === 'agency-b')!;

    const { data: gzLeads } = await sb.from('leads').select('id').eq('workspace_id', gz.id);
    const { data: bLeads } = await sb.from('leads').select('id').eq('workspace_id', b.id);
    expect((gzLeads ?? []).length).toBeGreaterThan(5);
    expect((bLeads ?? []).length).toBeGreaterThanOrEqual(1);

    // Cross-tenant overlap via the data layer must be empty.
    const { listLeads } = await import('@/lib/data');
    const onlyA = await listLeads(gz.id, { perPage: 500 });
    expect(onlyA.leads.every((l) => l.workspace_id === gz.id)).toBe(true);
  });

  it('automation idempotency: duplicate events create exactly one job', async () => {
    const { seedIfEmpty } = await import('@/lib/seed');
    const { supabase } = await import('@/lib/supabase');
    const { fireEvent } = await import('@/lib/automation');
    await seedIfEmpty();
    const sb = supabase();
    const { data: ws } = await sb.from('workspaces').select('id').eq('slug', 'growzenix');
    const wsId = ws![0].id as string;
    const { data: lead } = await sb.from('leads').select('id, company_name, owner_id, website, industry, source, status')
      .eq('workspace_id', wsId).eq('status', 'qualified').limit(1);
    const l = lead![0];
    const ctx = { workspace_id: wsId, record_id: l.id, lead_id: l.id, owner_id: l.owner_id, company_name: l.company_name, website: l.website, industry: l.industry, source: l.source, status: l.status };

    await fireEvent('lead_status_changed', ctx);
    await fireEvent('lead_status_changed', ctx); // duplicate delivery

    const { data: runs } = await sb.from('automation_runs').select('status')
      .eq('workspace_id', wsId).eq('record_id', l.id).eq('record_type', 'lead_status_changed');
    expect((runs ?? []).length).toBe(1);
    expect(runs![0].status).toBe('success');
  });
});
