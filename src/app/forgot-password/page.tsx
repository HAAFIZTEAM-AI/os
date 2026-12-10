'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/components/client/kit';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await api<{ dev_reset_link?: string }>('/api/auth/forgot', 'POST', { email });
    setBusy(false);
    setSent(true);
    const link = (res.data as { dev_reset_link?: string } | undefined)?.dev_reset_link;
    if (link) setDevLink(link);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-navy px-4">
      <div className="card w-full max-w-md space-y-4 p-6">
        <h1 className="text-lg font-bold text-navy">Reset your password</h1>
        {sent ? (
          <>
            <p className="text-sm text-slate-600">
              If that account exists, a reset link has been generated. In the MVP (no email provider
              connected) the link is written to the server log — ask your administrator.
            </p>
            {devLink && (
              <div className="rounded-lg bg-slate-50 p-3 text-xs">
                <div className="mb-1 font-semibold text-slate-600">Dev reset link:</div>
                <Link className="break-all text-brand hover:underline" href={devLink.replace(/^https?:\/\/[^/]+/, '')}>{devLink}</Link>
              </div>
            )}
          </>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <label className="block">
              <span className="label">Email</span>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <button className="btn-primary w-full" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
          </form>
        )}
        <div className="text-center text-xs"><Link href="/login" className="text-brand hover:underline">Back to sign in</Link></div>
      </div>
    </main>
  );
}
