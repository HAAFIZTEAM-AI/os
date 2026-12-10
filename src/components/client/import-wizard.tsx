'use client';

/**
 * Client widgets for the Lead Finder import wizard:
 * step 1 upload/paste CSV -> column mapping, step 2 preview (errors/duplicates),
 * step 3 commit.
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ErrorNote, Field, SuccessNote } from './kit';
import { StatusBadge } from '@/components/ui';
import { pretty } from '@/lib/format';

interface PreviewRow {
  index: number;
  values: Record<string, string | undefined>;
  errors: string[];
  duplicateOf?: string;
}

const FIELDS = [
  'company_name', 'website', 'industry', 'country', 'company_type', 'source', 'status',
  'notes', 'tags', 'contact_name', 'job_title', 'business_email', 'phone', 'linkedin_url',
];

export function ImportWizard() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<number, string | null>>({});
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [summary, setSummary] = useState({ valid: 0, invalid: 0, duplicates: 0 });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function onFile(f: File | null) {
    if (!f) return;
    setFileName(f.name);
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result || ''));
    reader.readAsText(f);
  }

  async function preview() {
    setBusy(true);
    setError(null);
    const res = await api<{
      headers: string[]; mapping: Record<number, string | null>; rows: PreviewRow[];
      valid: number; invalid: number; duplicates: number;
    }>('/api/import/preview', 'POST', { text });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || 'Preview failed');
      return;
    }
    setHeaders(res.data.headers);
    setMapping(res.data.mapping as Record<number, string | null>);
    setRows(res.data.rows);
    setSummary({ valid: res.data.valid, invalid: res.data.invalid, duplicates: res.data.duplicates });
    setStep(2);
  }

  async function commit() {
    setBusy(true);
    setError(null);
    const res = await api<{ created: number; skipped: { index: number; reason: string }[] }>(
      '/api/import/commit', 'POST', { text, mapping },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Import failed');
      return;
    }
    setSuccess(`Imported ${res.data?.created ?? 0} leads. ${res.data?.skipped?.length ?? 0} rows skipped.`);
    setStep(3);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {/* Step indicator */}
      <ol className="flex items-center gap-2 text-xs font-semibold text-slate-400">
        {['Upload CSV', 'Map & preview', 'Import'].map((label, i) => (
          <li key={label} className={`flex items-center gap-2 ${step >= i + 1 ? 'text-brand' : ''}`}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full ${step >= i + 1 ? 'bg-brand text-white' : 'bg-slate-100'}`}>{i + 1}</span>
            {label}
            {i < 2 && <span className="mx-1 text-slate-300">→</span>}
          </li>
        ))}
      </ol>

      <ErrorNote message={error} />
      <SuccessNote message={success} />

      {step === 1 && (
        <div className="card space-y-4 p-5">
          <Field label="Upload CSV file" hint="Header row required. Columns are auto-mapped (company, website, email, contact name, industry…)">
            <input
              type="file"
              accept=".csv,text/csv"
              className="input"
              onChange={(e) => onFile(e.target.files?.[0] ?? null)}
            />
          </Field>
          <Field label="…or paste CSV text">
            <textarea
              className="input min-h-[160px] font-mono text-xs"
              placeholder={'Company,Website,Email,Contact name,Industry\nAcme Ltd,https://acme.co.uk,john@acme.co.uk,John Doe,saas'}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => void preview()} disabled={busy || !text.trim()} className="btn-primary">
              {busy ? 'Analysing…' : 'Preview import'}
            </button>
            {fileName && <span className="text-xs text-slate-400">{fileName}</span>}
          </div>
          <p className="text-xs text-slate-400">
            Import rules: duplicates are detected inside this workspace only, by website domain and email.
            Invalid rows are reported and skipped — nothing is silently discarded.
          </p>
        </div>
      )}

      {step === 2 && (
        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="badge bg-emerald-100 text-emerald-700">{summary.valid} ready</span>
            <span className="badge bg-rose-100 text-rose-700">{summary.invalid} invalid</span>
            <span className="badge bg-amber-100 text-amber-700">{summary.duplicates} duplicates</span>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-bold text-navy">Column mapping</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {headers.map((h, i) => (
                <label key={i} className="flex items-center gap-2 text-xs">
                  <span className="w-28 truncate font-semibold text-slate-600">{h}</span>
                  <select
                    className="input py-1 text-xs"
                    value={mapping[i] ?? ''}
                    onChange={(e) => setMapping({ ...mapping, [i]: e.target.value || null })}
                  >
                    <option value="">— skip —</option>
                    {FIELDS.map((f) => <option key={f} value={f}>{pretty(f)}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>

          <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full">
              <thead className="sticky top-0 bg-slate-50">
                <tr>
                  <th className="th">Row</th>
                  <th className="th">Company</th>
                  <th className="th">Email</th>
                  <th className="th">Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.index} className="border-t border-slate-100">
                    <td className="td text-xs text-slate-400">{r.index}</td>
                    <td className="td">{r.values.company_name || '—'}</td>
                    <td className="td text-xs">{r.values.business_email || '—'}</td>
                    <td className="td">
                      {r.errors.length > 0 ? (
                        <StatusBadge status="rejected" />
                      ) : r.duplicateOf ? (
                        <StatusBadge status="blocked" />
                      ) : (
                        <StatusBadge status="approved" />
                      )}
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {r.errors.join('; ') || (r.duplicateOf ? `Duplicate of ${r.duplicateOf}` : 'Will be imported')}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex gap-3">
            <button className="btn-secondary" type="button" onClick={() => setStep(1)}>← Back</button>
            <button className="btn-primary" type="button" onClick={() => void commit()} disabled={busy || summary.valid === 0}>
              {busy ? 'Importing…' : `Import ${summary.valid} leads`}
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="card p-5">
          <h3 className="text-sm font-bold text-navy">Import complete</h3>
          <p className="mt-1 text-sm text-slate-500">{success}</p>
          <button className="btn-primary mt-4" type="button" onClick={() => router.push('/leads')}>
            Go to leads
          </button>
        </div>
      )}
    </div>
  );
}
