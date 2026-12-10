'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/components/client/kit';

function ResetForm() {
  const params = useSearchParams();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const token = params.get('token') || '';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await api('/api/auth/reset', 'POST', { token, password });
    setBusy(false);
    if (!res.ok) setError(res.error || 'Reset failed');
    else setDone(true);
  }

  return (
    <div className="card w-full max-w-md space-y-4 p-6">
      <h1 className="text-lg font-bold text-navy">Choose a new password</h1>
      {done ? (
        <p className="text-sm text-slate-600">
          Password updated. <Link href="/login" className="text-brand hover:underline">Sign in</Link>
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="label">New password (min 8 characters)</span>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
          </label>
          {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
          <button className="btn-primary w-full" disabled={busy || !token}>{busy ? 'Updating…' : 'Update password'}</button>
          {!token && <p className="text-xs text-rose-600">Missing reset token — use the link from your email.</p>}
        </form>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-navy px-4">
      <Suspense>
        <ResetForm />
      </Suspense>
    </main>
  );
}
