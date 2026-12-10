'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ErrorNote, SuccessNote } from './kit';

/**
 * Bulk action bar for the leads table: assign owner, add tag, set status, archive.
 * Reads checked checkboxes (class .lead-select) from the server-rendered table.
 */
export function LeadTableActions({ owners }: { owners: { id: string; name: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ownerId, setOwnerId] = useState('');
  const [tag, setTag] = useState('');

  function selectedIds(): string[] {
    return Array.from(document.querySelectorAll<HTMLInputElement>('input.lead-select:checked')).map((el) => el.value);
  }

  async function run(action: string, extra: Record<string, unknown> = {}) {
    const ids = selectedIds();
    if (!ids.length) { setError('Select at least one lead first'); return; }
    setBusy(true); setError(null); setSuccess(null);
    const res = await api('/api/leads/bulk', 'POST', { ids, action, ...extra });
    setBusy(false);
    if (!res.ok) { setError(res.error || 'Bulk action failed'); return; }
    setSuccess(`${action.replace('_', ' ')} applied to ${ids.length} leads`);
    router.refresh();
  }

  return (
    <div className="card mt-4 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bulk actions</span>
        <select className="input w-44 py-1.5 text-xs" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">Assign owner…</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <button
          className="btn-secondary py-1.5 text-xs"
          disabled={busy || !ownerId}
          onClick={() => void run('assign_owner', { owner_id: ownerId })}
        >Assign</button>
        <input className="input w-36 py-1.5 text-xs" placeholder="Add tag…" value={tag} onChange={(e) => setTag(e.target.value)} />
        <button className="btn-secondary py-1.5 text-xs" disabled={busy || !tag} onClick={() => void run('add_tag', { tag })}>Tag</button>
        <button className="btn-secondary py-1.5 text-xs" disabled={busy} onClick={() => void run('archive')}>Archive</button>
        <span className="ml-auto text-xs text-slate-400">Tip: use the checkboxes in the table</span>
      </div>
      <div className="mt-2 space-y-1">
        <ErrorNote message={error} />
        <SuccessNote message={success} />
      </div>
    </div>
  );
}
