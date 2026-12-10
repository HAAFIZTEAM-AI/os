'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ErrorNote, Field, SuccessNote } from './kit';

/**
 * Outreach composer: template + AI draft generation -> save as draft ->
 * salesperson review -> approve -> send (logged manually / via provider).
 * Do-not-contact is enforced server-side on save AND send.
 */
export function OutreachComposer({ leads, templates, preselectedLead }: {
  leads: { id: string; company_name: string }[];
  templates: { id: string; name: string; category: string }[];
  preselectedLead?: string;
}) {
  const router = useRouter();
  const [leadId, setLeadId] = useState(preselectedLead || leads[0]?.id || '');
  const [templateId, setTemplateId] = useState(templates[0]?.id || '');
  const [channel, setChannel] = useState('email');
  const [observation, setObservation] = useState('');
  const [subject, setSubject] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function generate() {
    setBusy(true); setError(null); setSuccess(null);
    const res = await api<{ subject: string; body: string; ai_model: string }>(
      '/api/outreach/generate', 'POST', { lead_id: leadId, template_id: templateId, observation },
    );
    setBusy(false);
    if (!res.ok || !res.data) { setError(res.error || 'Generation failed'); return; }
    setSubject(res.data.subject);
    setDraft(res.data.body);
    setSuccess(`Draft generated (${res.data.ai_model}) — review before saving.`);
  }

  async function save() {
    setBusy(true); setError(null); setSuccess(null);
    const res = await api('/api/outreach', 'POST', {
      lead_id: leadId, template_id: templateId, channel, subject, draft,
    });
    setBusy(false);
    if (!res.ok) { setError(res.error || 'Save failed'); return; }
    setSuccess('Saved — awaiting salesperson approval.');
    setSubject(''); setDraft('');
    router.refresh();
  }

  return (
    <div className="card space-y-3 p-4">
      <ErrorNote message={error} />
      <SuccessNote message={success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Lead">
          <select className="input" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
            {leads.map((l) => <option key={l.id} value={l.id}>{l.company_name}</option>)}
          </select>
        </Field>
        <Field label="Template">
          <select className="input" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.category})</option>)}
          </select>
        </Field>
        <Field label="Channel">
          <select className="input" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="email">Email</option>
            <option value="linkedin">LinkedIn (manual)</option>
          </select>
        </Field>
        <Field label="Specific observation" hint="Used by the AI to personalise the draft — factual points only">
          <input className="input" value={observation} onChange={(e) => setObservation(e.target.value)} placeholder="e.g. homepage CTA is below the fold" />
        </Field>
      </div>
      <div className="flex gap-2">
        <button className="btn-secondary" type="button" onClick={() => void generate()} disabled={busy || !leadId}>
          {busy ? 'Working…' : '✨ Generate AI draft'}
        </button>
      </div>
      <Field label="Subject">
        <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <Field label="Message draft" hint="Approval flow: AI draft → salesperson review → approve → send manually or via connected provider">
        <textarea className="input min-h-[180px]" value={draft} onChange={(e) => setDraft(e.target.value)} />
      </Field>
      <div className="flex items-center gap-3">
        <button className="btn-primary" type="button" onClick={() => void save()} disabled={busy || !draft.trim()}>
          Save for approval
        </button>
        <span className="text-xs text-slate-400">
          Every message must carry sender identity + a simple opt-out. Do-not-contact is enforced on send.
        </span>
      </div>
    </div>
  );
}
