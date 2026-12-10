'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ErrorNote, Field, Form, SubmitButton, SuccessNote, useSubmit } from './kit';
import { StatusBadge } from '@/components/ui';
import { pretty } from '@/lib/format';

export function LeadStatusControl({ leadId, status }: { leadId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <select
      className="input w-40 py-1.5 text-xs font-semibold"
      value={status}
      disabled={busy}
      onChange={async (e) => {
        setBusy(true);
        await api(`/api/leads/${leadId}`, 'PATCH', { status: e.target.value });
        setBusy(false);
        router.refresh();
      }}
    >
      {['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].map((s) => (
        <option key={s} value={s}>{pretty(s)}</option>
      ))}
    </select>
  );
}

export function AddContactForm({ leadId }: { leadId: string }) {
  const [open, setOpen] = useState(false);
  const { submit, busy, error, success } = useSubmit('/api/contacts');
  if (!open) {
    return <button className="btn-secondary py-1.5 text-xs" type="button" onClick={() => setOpen(true)}>+ Add contact</button>;
  }
  return (
    <Form className="space-y-2 rounded-lg border border-slate-200 p-3" onSubmit={async (d) => {
      const ok = await submit({ ...d, lead_id: leadId }, { successMessage: 'Contact added' });
      if (ok) setOpen(false);
    }}>
      <ErrorNote message={error} />
      <SuccessNote message={success} />
      <div className="grid grid-cols-2 gap-2">
        <input className="input" name="name" placeholder="Full name *" required />
        <input className="input" name="job_title" placeholder="Job title" />
        <input className="input" name="business_email" type="email" placeholder="Business email" />
        <input className="input" name="phone" placeholder="Phone" />
      </div>
      <input className="input" name="linkedin_url" placeholder="LinkedIn URL" />
      <input className="input" name="lawful_basis_notes" placeholder="Lawful basis / data source notes (UK compliance)" />
      <div className="flex gap-2">
        <SubmitButton busy={busy} className="btn-primary py-1.5 text-xs">Save contact</SubmitButton>
        <button className="btn-ghost py-1.5 text-xs" type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </Form>
  );
}

export function CreateDealForm({ leadId, currency }: { leadId: string; currency: string }) {
  const [open, setOpen] = useState(false);
  const { submit, busy, error } = useSubmit('/api/deals');
  if (!open) return <button className="btn-secondary py-1.5 text-xs" type="button" onClick={() => setOpen(true)}>+ Create deal</button>;
  return (
    <Form className="space-y-2 rounded-lg border border-slate-200 p-3" onSubmit={async (d) => {
      const ok = await submit({ ...d, lead_id: leadId });
      if (ok) setOpen(false);
    }}>
      <ErrorNote message={error} />
      <div className="grid grid-cols-2 gap-2">
        <input className="input" name="title" placeholder="Deal title *" required />
        <input className="input" name="service" placeholder="Service (SEO, Web Design…)" />
        <input className="input" name="amount" type="number" min="0" placeholder="Amount" />
        <select className="input" name="currency" defaultValue={currency}>
          <option value="GBP">GBP</option>
          <option value="USD">USD</option>
        </select>
        <input className="input" name="expected_close_date" type="date" />
        <select className="input" name="stage" defaultValue="New Prospect">
          {['New Prospect', 'Qualified', 'Audit Prepared', 'Contacted', 'Interested', 'Meeting Booked', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <SubmitButton busy={busy} className="btn-primary py-1.5 text-xs">Create deal</SubmitButton>
        <button className="btn-ghost py-1.5 text-xs" type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </Form>
  );
}

export function QuickTaskForm({ leadId }: { leadId: string }) {
  const { submit, busy, error, success } = useSubmit('/api/tasks');
  return (
    <Form className="space-y-2" onSubmit={async (d) => { await submit({ ...d, lead_id: leadId }, { successMessage: 'Task created' }); }}>
      <ErrorNote message={error} />
      <SuccessNote message={success} />
      <input className="input" name="title" placeholder="New task…" required />
      <div className="flex gap-2">
        <input className="input" name="due_at" type="date" />
        <select className="input" name="priority" defaultValue="medium">
          <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
        </select>
        <SubmitButton busy={busy} className="btn-primary py-1.5 text-xs">Add</SubmitButton>
      </div>
    </Form>
  );
}

interface AuditRow {
  id: string; website_url: string; status: string; ai_model: string; created_at: string;
  observations_json: string; recommendations_json: string; outreach_angle: string | null;
}

export function AuditPanel({ leadId, website, companyName, audits }: {
  leadId: string; website: string | null; companyName: string; audits: AuditRow[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');

  async function generate() {
    setBusy(true);
    setError(null);
    const res = await api(`/api/leads/${leadId}/audit`, 'POST', { website_url: website, user_notes: notes });
    setBusy(false);
    if (!res.ok) { setError(res.error || 'Audit generation failed'); return; }
    router.refresh();
  }

  async function setStatus(auditId: string, status: string) {
    await api(`/api/audits/${auditId}`, 'PATCH', { status });
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <ErrorNote message={error} />
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
        AI audits only reference publicly visible pages and information you provide. This system has
        <strong> no analytics access</strong> and never invents traffic, ranking or revenue figures. Every
        finding carries a source URL or a <em>“manual review required”</em> label. The audit stays a
        <strong> draft</strong> until a salesperson approves it.
      </div>
      <div>
        <textarea
          className="input min-h-[70px]"
          placeholder="Optional: add facts you verified on the website (services, positioning, visible issues) — the audit will only use these + the URL."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <button className="btn-primary mt-2" type="button" onClick={() => void generate()} disabled={busy || !website}>
          {busy ? 'Generating draft…' : 'Generate AI Audit'}
        </button>
        {!website && <p className="mt-1 text-xs text-rose-500">Add a website to the lead first.</p>}
      </div>

      {audits.map((a) => {
        const observations = JSON.parse(a.observations_json) as { section: string; finding: string; source_label: string }[];
        const recommendations = JSON.parse(a.recommendations_json) as { title: string; detail: string; service: string }[];
        return (
          <div key={a.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-navy">Audit for {companyName} <span className="font-normal text-slate-400">({a.ai_model})</span></div>
              <div className="flex items-center gap-2">
                <StatusBadge status={a.status} />
                {a.status === 'draft' && (
                  <>
                    <button className="btn-primary py-1 text-xs" type="button" onClick={() => void setStatus(a.id, 'approved')}>Approve</button>
                    <button className="btn-secondary py-1 text-xs" type="button" onClick={() => void setStatus(a.id, 'rejected')}>Reject</button>
                  </>
                )}
              </div>
            </div>
            <div className="mt-3 space-y-2">
              {observations.map((o, i) => (
                <div key={i} className="rounded-lg bg-slate-50 p-2.5">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{o.section}</div>
                  <div className="mt-0.5 text-sm text-slate-700">{o.finding}</div>
                  <div className="mt-1 text-[11px] italic text-slate-400">{o.source_label}</div>
                </div>
              ))}
            </div>
            <div className="mt-3">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Recommended improvements</div>
              <ul className="mt-1 space-y-1.5">
                {recommendations.map((r, i) => (
                  <li key={i} className="text-sm text-slate-700">
                    <strong>{r.title}</strong> — {r.detail} <span className="badge bg-brand-light text-brand-dark">{r.service}</span>
                  </li>
                ))}
              </ul>
            </div>
            {a.outreach_angle && (
              <div className="mt-3 rounded-lg border border-brand/30 bg-brand-light/40 p-2.5">
                <div className="text-xs font-bold uppercase tracking-wide text-brand-dark">Suggested outreach angle</div>
                <div className="mt-0.5 text-sm text-slate-700">{a.outreach_angle}</div>
              </div>
            )}
          </div>
        );
      })}
      {audits.length === 0 && <p className="text-sm text-slate-400">No audits yet.</p>}
    </div>
  );
}

export function DeleteLeadButton({ leadId, companyName }: { leadId: string; companyName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn-danger"
      disabled={busy}
      onClick={async () => {
        if (!confirm(`Delete "${companyName}" and all its records? This cannot be undone.`)) return;
        setBusy(true);
        const res = await api(`/api/leads/${leadId}`, 'DELETE');
        setBusy(false);
        if (res.ok) router.push('/leads');
        else alert(res.error || 'Delete failed');
      }}
    >
      {busy ? 'Deleting…' : 'Delete lead'}
    </button>
  );
}
