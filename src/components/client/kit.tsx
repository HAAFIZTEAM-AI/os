'use client';

/**
 * Small client-side kit: API helper + form primitives shared by all client widgets.
 */

import { useRouter } from 'next/navigation';
import { useState, type ReactNode, type FormEvent } from 'react';

export async function api<T = unknown>(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'POST',
  body?: unknown,
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({ ok: false, error: 'Invalid server response' }));
  return json;
}

export function useSubmit(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'POST') {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const submit = async (
    body: unknown,
    opts: { successMessage?: string; onSuccess?: (data: unknown) => void; refresh?: boolean; redirect?: string } = {},
  ): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api(path, method, body);
      if (!res.ok) {
        setError(res.error || 'Something went wrong');
        return false;
      }
      setSuccess(opts.successMessage ?? 'Saved');
      opts.onSuccess?.(res.data);
      if (opts.redirect) router.push(opts.redirect);
      else if (opts.refresh !== false) router.refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Network error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { submit, busy, error, success, setError, setSuccess };
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
      {message}
    </div>
  );
}

export function SuccessNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status">
      {message}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-slate-400">{hint}</span> : null}
    </label>
  );
}

export function SubmitButton({
  busy, children, className = 'btn-primary', type = 'submit',
}: { busy?: boolean; children: ReactNode; className?: string; type?: 'submit' | 'button'; }) {
  return (
    <button type={type} className={className} disabled={busy} aria-busy={busy || undefined}>
      {busy ? 'Working…' : children}
    </button>
  );
}

/** Handles a form submit by gathering named fields into an object. */
export function Form({
  onSubmit, children, className = 'space-y-4',
}: { onSubmit: (data: Record<string, FormDataEntryValue>) => void | Promise<void>; children: ReactNode; className?: string }) {
  return (
    <form
      className={className}
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const data: Record<string, FormDataEntryValue> = {};
        fd.forEach((v, k) => { data[k] = v; });
        void onSubmit(data);
      }}
    >
      {children}
    </form>
  );
}
