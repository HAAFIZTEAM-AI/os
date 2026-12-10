import { listActiveScoringRules, type ScoringRuleRow } from './data';
import type { Lead } from './types';

/**
 * Lead scoring engine (Developer Brief section 7).
 * Rules are per-workspace; the score is recomputed on every create/update.
 */

export type ScoringRule = ScoringRuleRow;

export async function loadScoringRules(workspaceId: string): Promise<ScoringRule[]> {
  return listActiveScoringRules(workspaceId);
}

function ruleMatches(lead: Partial<Lead>, r: ScoringRule): boolean {
  const actual = String((lead as Record<string, unknown>)[r.field] ?? '').toLowerCase();
  const expected = String(r.value ?? '').toLowerCase();
  switch (r.operator) {
    case 'equals': return actual === expected;
    case 'not_equals': return actual !== expected;
    case 'contains': return expected !== '' && actual.includes(expected);
    case 'not_empty': return actual.trim() !== '';
    default: return false;
  }
}

export function computeScore(lead: Partial<Lead>, rules: ScoringRule[]): { score: number; breakdown: { rule: string; points: number }[] } {
  let score = 0;
  const breakdown: { rule: string; points: number }[] = [];
  for (const r of rules) {
    if (ruleMatches(lead, r)) {
      score += r.points;
      breakdown.push({ rule: r.name, points: r.points });
    }
  }
  return { score, breakdown };
}
