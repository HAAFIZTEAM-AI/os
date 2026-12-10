/**
 * CSV parsing / column mapping / validation / duplicate detection for Lead Finder import.
 * No external dependencies: RFC-4180-style parser with quoted fields.
 */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  row.push(field);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}

export const IMPORT_FIELDS = [
  'company_name', 'website', 'industry', 'country', 'company_type', 'source', 'status',
  'notes', 'tags', 'contact_name', 'job_title', 'business_email', 'phone', 'linkedin_url',
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];

const HEADER_ALIASES: Record<string, ImportField> = {
  company: 'company_name', 'company name': 'company_name', 'company_name': 'company_name', organisation: 'company_name', organization: 'company_name', business: 'company_name',
  website: 'website', 'web site': 'website', url: 'website', 'website url': 'website', domain: 'website',
  industry: 'industry', sector: 'industry',
  country: 'country', location: 'country',
  'company type': 'company_type', 'company_type': 'company_type', 'business type': 'company_type',
  source: 'source', 'lead source': 'source',
  status: 'status', stage: 'status',
  notes: 'notes', note: 'notes', comments: 'notes',
  tags: 'tags', tag: 'tags',
  'contact name': 'contact_name', 'contact_name': 'contact_name', name: 'contact_name', 'full name': 'contact_name',
  'job title': 'job_title', 'job_title': 'job_title', title: 'job_title', position: 'job_title',
  email: 'business_email', 'business_email': 'business_email', 'business email': 'business_email', 'e-mail': 'business_email', 'work email': 'business_email',
  phone: 'phone', 'phone number': 'phone', telephone: 'phone', mobile: 'phone',
  linkedin: 'linkedin_url', 'linkedin url': 'linkedin_url', linkedin_url: 'linkedin_url', 'linkedin profile': 'linkedin_url',
};

export function autoMapColumns(headers: string[]): Record<number, ImportField | null> {
  const map: Record<number, ImportField | null> = {};
  headers.forEach((h, i) => {
    const key = h.trim().toLowerCase();
    map[i] = HEADER_ALIASES[key] ?? null;
  });
  return map;
}

export interface ParsedRow {
  index: number; // 1-based data row number (excluding header)
  values: Partial<Record<ImportField, string>>;
  errors: string[];
  duplicateOf?: string; // company/domain/email match description
}

export function normalizeDomain(website: string | null | undefined): string | null {
  if (!website) return null;
  let d = website.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].split('?')[0];
  return d || null;
}

export interface DuplicateChecker {
  isDuplicate(domain: string | null, email: string | null): string | null | Promise<string | null>;
}

export async function buildRows(
  data: string[][],
  colMap: Record<number, ImportField | null>,
  checker: DuplicateChecker,
): Promise<{ rows: ParsedRow[]; valid: number; invalid: number; duplicates: number }> {
  const rows: ParsedRow[] = [];
  for (const [i, cells] of data.entries()) {
    const values: Partial<Record<ImportField, string>> = {};
    cells.forEach((cell, ci) => {
      const f = colMap[ci];
      if (f) values[f] = (values[f] ? `${values[f]} ` : '') + cell.trim();
    });
    const errors: string[] = [];
    if (!values.company_name) errors.push('Company name is required');
    if (values.business_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.business_email)) {
      errors.push('Invalid email format');
    }
    if (values.website && !normalizeDomain(values.website)) errors.push('Invalid website');
    const row: ParsedRow = { index: i + 1, values, errors };
    if (errors.length === 0) {
      const dup = await checker.isDuplicate(normalizeDomain(values.website), values.business_email?.toLowerCase() ?? null);
      if (dup) row.duplicateOf = dup;
    }
    rows.push(row);
  }
  return {
    rows,
    valid: rows.filter((r) => r.errors.length === 0 && !r.duplicateOf).length,
    invalid: rows.filter((r) => r.errors.length > 0).length,
    duplicates: rows.filter((r) => r.duplicateOf).length,
  };
}

export function toCsv(headers: string[], rows: (string | number | null)[][]): string {
  const esc = (v: string | number | null): string => {
    const s = v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}
