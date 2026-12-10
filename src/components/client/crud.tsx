'use client';

/**
 * Generic CRUD client widgets used across list pages:
 * QuickForm (config-driven create form), PatchSelect (inline status edits),
 * DeleteButton (with confirm). All refresh server components after mutation.
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ErrorNote, SuccessNote, SubmitButton, Form } from './kit';

export interface FieldDef {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'datetime-local' | 'email' | 'textarea' | 'select';
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  hint?: string;
}

export function QuickForm({
  endpoint, fields, submitLabel = 'Save', successMessage = 'Saved', extra, className, onDone,
}: {
  endpoint: string;
  fields: FieldDef[];
  submitLabel?: string;
  successMessage?: string;
  extra?: Record<string, unknown>;
  className?: string;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  return (
    <Form
      className={className ?? 'grid gap-3 sm:grid-cols-2'}
      onSubmit={async (d) => {
        setBusy(true); setError(null); setSuccess(null);
        const res = await api(endpoint, 'POST', { ...d, ...extra });
        setBusy(false);
        if (!res.ok) { setError(res.error || 'Save failed'); return; }
        setSuccess(successMessage);
        router.refresh();
        onDone?.();
      }}
    >
      <ErrorNote message={error} />
      <SuccessNote message={success} />
      {fields.map((f) => (
        <label key={f.name} className={f.type === 'textarea' ? 'block sm:col-span-2' : 'block'}>
          <span className="label">{f.label}{f.required ? ' *' : ''}</span>
          {f.type === 'textarea' ? (
            <textarea className="input min-h-[80px]" name={f.name} required={f.required} placeholder={f.placeholder} defaultValue={f.defaultValue} />
          ) : f.type === 'select' ? (
            <select className="input" name={f.name} required={f.required} defaultValue={f.defaultValue ?? f.options?.[0]?.value}>
              {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : (
            <input className="input" type={f.type ?? 'text'} name={f.name} required={f.required} placeholder={f.placeholder} defaultValue={f.defaultValue} />
          )}
          {f.hint && <span className="mt-1 block text-xs text-slate-400">{f.hint}</span>}
        </label>
      ))}
      <div className="sm:col-span-2">
        <SubmitButton busy={busy}>{submitLabel}</SubmitButton>
      </div>
    </Form>
  );
}

export function PatchSelect({
  endpoint, field, value, options, label,
}: {
  endpoint: string; field: string; value: string;
  options: { value: string; label: string }[]; label?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <select
      className="input w-auto py-1 text-xs font-semibold"
      aria-label={label || field}
      value={value}
      disabled={busy}
      onChange={async (e) => {
        setBusy(true);
        await api(endpoint, 'PATCH', { [field]: e.target.value });
        setBusy(false);
        router.refresh();
      }}
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function DeleteButton({ endpoint, confirmText, label = 'Delete' }: {
  endpoint: string; confirmText: string; label?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn-ghost py-1 text-xs text-rose-500"
      disabled={busy}
      onClick={async () => {
        if (!confirm(confirmText)) return;
        setBusy(true);
        const res = await api(endpoint, 'DELETE');
        setBusy(false);
        if (!res.ok) alert(res.error || 'Delete failed');
        router.refresh();
      }}
    >
      {busy ? '…' : label}
    </button>
  );
}

export function PatchButton({
  endpoint, body, label, className = 'btn-secondary py-1 text-xs',
}: {
  endpoint: string; body: Record<string, unknown>; label: string; className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const res = await api(endpoint, 'PATCH', body);
        setBusy(false);
        if (!res.ok) alert(res.error || 'Update failed');
        router.refresh();
      }}
    >
      {busy ? '…' : label}
    </button>
  );
}

export function PostButton({
  endpoint, body, label, className = 'btn-primary py-1.5 text-xs', confirmText,
}: {
  endpoint: string; body?: Record<string, unknown>; label: string; className?: string; confirmText?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={className}
      disabled={busy}
      onClick={async () => {
        if (confirmText && !confirm(confirmText)) return;
        setBusy(true);
        const res = await api(endpoint, 'POST', body ?? {});
        setBusy(false);
        if (!res.ok) alert(res.error || 'Action failed');
        router.refresh();
      }}
    >
      {busy ? '…' : label}
    </button>
  );
}
