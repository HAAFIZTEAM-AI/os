'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/components/client/kit';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('owner@growzenix.com');
  const [password, setPassword] = useState('Demo1234!');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await api('/api/auth/login', 'POST', { email, password });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Login failed');
      return;
    }
    router.push('/dashboard');
    router.refresh();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-navy px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-lg font-black text-white">G</div>
          <h1 className="text-2xl font-bold text-white">Growzenix SalesOS</h1>
          <p className="mt-1 text-sm text-slate-300">CRM · AI Sales Assistant · Automation</p>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6">
          <label className="block">
            <span className="label">Email</span>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </label>
          <label className="block">
            <span className="label">Password</span>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </label>
          {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
          <button className="btn-primary w-full" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <div className="text-center text-xs text-slate-400">
            <Link href="/forgot-password" className="text-brand hover:underline">Forgot password?</Link>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
            <strong className="text-slate-600">MVP demo logins:</strong><br />
            owner@growzenix.com · manager@growzenix.com · james@growzenix.com · analyst@growzenix.com<br />
            Password: <code className="rounded bg-slate-200 px-1">Demo1234!</code>
          </div>
        </form>
      </div>
    </main>
  );
}
