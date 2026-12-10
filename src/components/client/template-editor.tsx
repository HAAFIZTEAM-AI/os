'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ErrorNote, SuccessNote } from './kit';

export function TemplateEditor({ template }: {
  template: { id: string; name: string; category: string; channel: string; subject: string; body: string };
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: template.name, subject: template.subject, body: template.body, category: template.category });

  async function save() {
    setBusy(true); setError(null);
    const res = await api(`/api/templates/${template.id}`, 'PATCH', form);
    setBusy(false);
    if (!res.ok) { setError(res.error || 'Save failed'); return; }
    setEditing(false);
    router.refresh();
  }

  async function remove() {
    if (!confirm(`Delete template "${template.name}"?`)) return;
    await api(`/api/templates/${template.id}`, 'DELETE');
    router.refresh();
  }

  if (!editing) {
    return (
      <div className="rounded-lg border border-slate-100 p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-navy">{template.name}</div>
            <div className="text-xs text-slate-400">{template.category} · {template.channel}{template.subject ? ` · "${template.subject}"` : ''}</div>
            <pre className="mt-2 whitespace-pre-wrap text-xs text-slate-500">{template.body.slice(0, 220)}{template.body.length > 220 ? '…' : ''}</pre>
          </div>
          <div className="flex gap-1">
            <button className="btn-secondary py-1 text-xs" type="button" onClick={() => setEditing(true)}>Edit</button>
            <button className="btn-ghost py-1 text-xs text-rose-500" type="button" onClick={() => void remove()}>Delete</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-brand/40 bg-brand-light/20 p-3">
      <ErrorNote message={error} />
      <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Template name" />
      <input className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Subject" />
      <textarea className="input min-h-[140px]" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
      <div className="flex gap-2">
        <button className="btn-primary py-1 text-xs" type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="btn-ghost py-1 text-xs" type="button" onClick={() => setEditing(false)}>Cancel</button>
      </div>
      <p className="text-[11px] text-slate-400">
        Available variables: {'{{contact_name}} {{company}} {{industry}} {{website}} {{observation}} {{sender_name}} {{sender_company}}'}
      </p>
    </div>
  );
}
