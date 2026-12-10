import { all } from './db';
import type { Lead } from './types';

/**
 * Configurable lead scoring: workspace-defined rules (scoring_rules table).
 * Rule fields: industry | website | budget_fit | decision_maker_identified | company_type | source
 * Operators: equals | contains | not_empty | in
 */

export interface ScoringRule {
  id: string;
  workspace_id: string;
  name: string;
  field: string;
  operator: string;
  value: string;
  points: number;
  active: number;
}

export function loadScoringRules(workspaceId: string): ScoringRule[] {
  return all<ScoringRule>('SELECT * FROM scoring_rules WHERE workspace_id = ? AND active = 1', workspaceId);
}

function fieldValue(lead: Partial<Lead>, field: string): string {
  switch (field) {
    case 'website':
      return lead.website ? 'yes' : '';
    case 'budget_fit':
      return lead.budget_fit ? 'yes' : '';
    case 'decision_maker_identified':
      return lead.decision_maker_identified ? 'yes' : '';
    default:
      return String((lead as Record<string, unknown>)[field] ?? '');
  }
}

export function ruleMatches(rule: Pick<ScoringRule, 'field' | 'operator' | 'value'>, lead: Partial<Lead>): boolean {
  const actual = fieldValue(lead, rule.field).toLowerCase();
  const expected = (rule.value || '').toLowerCase();
  switch (rule.operator) {
    case 'equals':
      return actual === expected;
    case 'contains':
      return actual.includes(expected) && expected !== '';
    case 'not_empty':
      return actual.trim() !== '' && actual !== 'no';
    case 'in':
      return expected.split(',').map((s) => s.trim()).includes(actual);
    default:
      return false;
  }
}

/** Compute score and which rules matched. Score is clamped 0..100. */
export function computeScore(lead: Partial<Lead>, rules: ScoringRule[]): { score: number; matched: string[] } {
  const matched: string[] = [];
  let score = 0;
  for (const r of rules) {
    if (ruleMatches(r, lead)) {
      score += r.points;
      matched.push(r.name);
    }
  }
  return { score: Math.max(0, Math.min(100, score)), matched };
}
