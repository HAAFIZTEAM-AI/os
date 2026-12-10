import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Use a scratch DB for tests, then load the libs.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesos-test-'));
process.env.SALESOS_DB_PATH = path.join(tmpDir, 'test.db');

import { all, db, get, insert, newId, nowIso } from '@/lib/db';
import { seedIfEmpty } from '@/lib/seed';
import { computeScore, loadScoringRules } from '@/lib/scoring';
import { autoMapColumns, buildRows, normalizeDomain, parseCsv, toCsv } from '@/lib/csv';
import { conditionsMet, fireEvent, sweepDue, type AutomationRule } from '@/lib/automation';
import { can } from '@/lib/rbac';
import { hashPassword, verifyPassword } from '@/lib/auth';

beforeAll(() => {
  seedIfEmpty();
});

describe('multi-tenant data model', () => {
  it('seeds two isolated workspaces', () => {
    const ws = all<{ id: string; agency_name: string }>('SELECT id, agency_name FROM workspaces');
    expect(ws.length).toBe(2);
    expect(ws.map((w) => w.agency_name)).toContain('Growzenix');
  });

  it('keeps workspace data isolated at query level', () => {
    const growzenix = get<{ id: string }>("SELECT id FROM workspaces WHERE slug = 'growzenix'")!;
    const agencyB = get<{ id: string }>("SELECT id FROM workspaces WHERE slug = 'agency-b'")!;
    const gzLeads = all('SELECT id FROM leads WHERE workspace_id = ?', growzenix.id);
    const bLeads = all('SELECT id FROM leads WHERE workspace_id = ?', agencyB.id);
    expect(gzLeads.length).toBeGreaterThan(5);
    expect(bLeads.length).toBe(1);
    // Agency B data must not appear when scoping by Growzenix workspace id.
    const overlap = all('SELECT id FROM leads WHERE workspace_id = ? AND id IN (SELECT id FROM leads WHERE workspace_id = ?)', growzenix.id, agencyB.id);
    expect(overlap.length).toBe(0);
  });

  it('every tenant table carries workspace_id', () => {
    const tenantTables = [
      'leads', 'contacts', 'deals', 'activities', 'tasks', 'audits', 'templates',
      'outreach_messages', 'meetings', 'proposals', 'clients', 'onboarding_items',
      'invoices', 'automation_rules', 'automation_runs', 'notifications',
    ];
    for (const t of tenantTables) {
      const cols = all<{ name: string }>(`PRAGMA table_info(${t})`);
      expect(cols.map((c) => c.name), `${t} must have workspace_id`).toContain('workspace_id');
    }
  });
});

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
  it('scores a lead against workspace rules', () => {
    const ws = get<{ id: string }>("SELECT id FROM workspaces WHERE slug = 'growzenix'")!;
    const rules = loadScoringRules(ws.id);
    expect(rules.length).toBeGreaterThan(3);
    const { score, matched } = computeScore(
      {
        industry: 'ecommerce', website: 'https://x.co.uk', budget_fit: 1,
        decision_maker_identified: 1, company_type: 'corporate_subscriber', source: 'referral',
      },
      rules,
    );
    expect(matched.length).toBeGreaterThanOrEqual(5);
    expect(score).toBe(100);
    const cold = computeScore({ industry: 'other', website: null, source: 'ads' }, rules);
    expect(cold.score).toBe(0);
  });
});

describe('csv import pipeline', () => {
  it('parses quoted CSV', () => {
    const rows = parseCsv('a,b\n"x,1","he said ""hi"""');
    expect(rows).toEqual([['a', 'b'], ['x,1', 'he said "hi"']]);
  });

  it('auto-maps headers, validates rows and detects duplicates', () => {
    const ws = get<{ id: string }>("SELECT id FROM workspaces WHERE slug = 'growzenix'")!;
    const text = [
      'Company,Website,Email,Contact name,Industry',
      'Acme Ltd,https://acme.co.uk,john@acme.co.uk,John Doe,saas',
      'Bad Row,,not-an-email,,',                                  // invalid email
      'BrightRetail copy,https://brightretail.co.uk,,Someone,',   // duplicate domain (seeded)
      'Valid GmbH,https://valid.de,ceo@valid.de,Maria,ecommerce',
    ].join('\n');
    const rows = parseCsv(text);
    const mapping = autoMapColumns(rows[0]);
    expect(mapping[0]).toBe('company_name');
    expect(mapping[2]).toBe('business_email');
    const built = buildRows(rows.slice(1), mapping, {
      isDuplicate(domain, email) {
        if (domain && get('SELECT id FROM leads WHERE workspace_id = ? AND domain = ?', ws.id, domain)) return 'existing lead (domain)';
        if (email && get('SELECT id FROM contacts WHERE workspace_id = ? AND LOWER(business_email) = ?', ws.id, email)) return 'existing contact (email)';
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
      actions_json: '[]', delay_seconds: 0, active: 1,
    };
    expect(conditionsMet(rule, { status: 'qualified' })).toBe(true);
    expect(conditionsMet(rule, { status: 'new' })).toBe(false);
  });

  it('is idempotent: duplicate events do not create duplicate jobs', () => {
    const ws = get<{ id: string }>("SELECT id FROM workspaces WHERE slug = 'growzenix'")!;
    const lead = get<{ id: string; company_name: string; owner_id: string; website: string; industry: string }>(
      "SELECT * FROM leads WHERE workspace_id = ? AND status = 'qualified' LIMIT 1", ws.id)!;
    const before = get<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ?', ws.id)!;
    const ctx = {
      workspace_id: ws.id, record_id: lead.id, lead_id: lead.id, owner_id: lead.owner_id,
      company_name: lead.company_name, website: lead.website, industry: lead.industry,
      source: 'manual', status: 'qualified',
    };
    fireEvent('lead_status_changed', ctx);
    fireEvent('lead_status_changed', ctx); // duplicate delivery
    const after = get<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ?', ws.id)!;
    // "Lead qualified -> create AI audit task" rule creates exactly one task despite two events.
    expect(after.n - before.n).toBe(1);
    const runs = all<{ status: string }>('SELECT * FROM automation_runs WHERE workspace_id = ? AND rule_id IN (SELECT id FROM automation_rules WHERE workspace_id = ? AND trigger = ?)', ws.id, ws.id, 'lead_status_changed');
    expect(runs.length).toBe(1);
    expect(runs[0].status).toBe('success');
  });

  it('does not leak automation actions across workspaces', () => {
    const ws = get<{ id: string }>("SELECT id FROM workspaces WHERE slug = 'agency-b'")!;
    const before = get<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ?', ws.id)!;
    fireEvent('lead_created', { workspace_id: ws.id, record_id: 'x', lead_id: 'x', source: 'website_form', company_name: 'X' });
    const after = get<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ?', ws.id)!;
    // Agency B has no rules seeded -> no tasks created there.
    expect(after.n).toBe(before.n);
  });

  it('sweep marks overdue invoices and respects idempotency', () => {
    const ws = get<{ id: string }>("SELECT id FROM workspaces WHERE slug = 'growzenix'")!;
    sweepDue(ws.id);
    const overdue = all('SELECT id FROM invoices WHERE workspace_id = ? AND status = ?', ws.id, 'overdue');
    expect(overdue.length).toBeGreaterThanOrEqual(1);
    const runsBefore = get<{ n: number }>("SELECT COUNT(*) AS n FROM automation_runs WHERE workspace_id = ? AND record_type = 'invoice_due'", ws.id)!;
    sweepDue(ws.id); // second sweep must not duplicate work
    const runsAfter = get<{ n: number }>("SELECT COUNT(*) AS n FROM automation_runs WHERE workspace_id = ? AND record_type = 'invoice_due'", ws.id)!;
    expect(runsAfter.n).toBe(runsBefore.n);
  });
});

describe('finance maths', () => {
  it('MRR only counts recurring retainers; revenue splits by currency', () => {
    const ws = get<{ id: string }>("SELECT id FROM workspaces WHERE slug = 'growzenix'")!;
    const mrr = get<{ v: number }>(
      `SELECT COALESCE(SUM(retainer_amount), 0) AS v FROM clients
       WHERE workspace_id = ? AND status = 'active' AND billing_cycle IN ('monthly','quarterly','yearly')`, ws.id)!;
    // Only The Coffee Foundry (1200/mo) qualifies; Oakwood (one-time) must be excluded.
    expect(mrr.v).toBe(1200);
    const paid = all<{ currency: string; total: number }>(
      "SELECT currency, SUM(amount) AS total FROM invoices WHERE workspace_id = ? AND status = 'paid' GROUP BY currency", ws.id);
    expect(paid.length).toBeGreaterThan(0);
    expect(paid[0].currency).toBe('GBP');
  });
});

describe('database integrity', () => {
  it('uses WAL mode and has expected tables', () => {
    const mode = get<{ journal_mode: string }>('PRAGMA journal_mode')!;
    expect(mode.journal_mode.toLowerCase()).toBe('wal');
    const tables = all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    for (const t of ['workspaces', 'users', 'memberships', 'leads', 'deals', 'invoices', 'audit_logs', 'automation_runs']) {
      expect(tables.map((x) => x.name)).toContain(t);
    }
  });
});
