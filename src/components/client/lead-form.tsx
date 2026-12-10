'use client';

import { useRouter } from 'next/navigation';
import { ErrorNote, Field, Form, SubmitButton, useSubmit } from './kit';

export function LeadForm({ initial }: { initial?: Record<string, string | number | null> }) {
  const router = useRouter();
  const { submit, busy, error } = useSubmit('/api/leads');

  return (
    <div className="card p-6">
      <Form onSubmit={async (d) => {
        const ok = await submit(d, { redirect: `/leads` });
        if (!ok) return;
        router.push('/leads');
      }}>
        <ErrorNote message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company name *">
            <input className="input" name="company_name" required defaultValue={initial?.company_name ?? ''} />
          </Field>
          <Field label="Website">
            <input className="input" name="website" placeholder="https://example.co.uk" defaultValue={initial?.website ?? ''} />
          </Field>
          <Field label="Industry">
            <input className="input" name="industry" placeholder="ecommerce, saas, healthcare…" defaultValue={initial?.industry ?? ''} />
          </Field>
          <Field label="Country">
            <input className="input" name="country" placeholder="United Kingdom" defaultValue={initial?.country ?? ''} />
          </Field>
          <Field label="Company type (UK compliance)" hint="Corporate subscriber vs sole trader affects PECR rules">
            <select className="input" name="company_type" defaultValue={initial?.company_type ?? 'unknown'}>
              <option value="unknown">Unknown</option>
              <option value="corporate_subscriber">Corporate subscriber (Ltd/PLC)</option>
              <option value="sole_trader">Sole trader</option>
              <option value="partnership">Partnership</option>
            </select>
          </Field>
          <Field label="Lead source">
            <select className="input" name="source" defaultValue="manual">
              <option value="manual">Manual</option>
              <option value="website_form">Website form</option>
              <option value="referral">Referral</option>
              <option value="linkedin">LinkedIn / manual research</option>
              <option value="ads">Ads</option>
            </select>
          </Field>
          <Field label="Contact name">
            <input className="input" name="contact_name" defaultValue={initial?.contact_name ?? ''} />
          </Field>
          <Field label="Job title">
            <input className="input" name="job_title" defaultValue={initial?.job_title ?? ''} />
          </Field>
          <Field label="Business email">
            <input className="input" name="business_email" type="email" defaultValue={initial?.business_email ?? ''} />
          </Field>
          <Field label="Phone">
            <input className="input" name="phone" defaultValue={initial?.phone ?? ''} />
          </Field>
          <Field label="LinkedIn URL">
            <input className="input" name="linkedin_url" placeholder="linkedin.com/in/…" defaultValue={initial?.linkedin_url ?? ''} />
          </Field>
          <Field label="Tags (comma separated)">
            <input className="input" name="tags" placeholder="priority, uk" defaultValue={initial?.tags ?? ''} />
          </Field>
        </div>
        <Field label="Notes">
          <textarea className="input min-h-[90px]" name="notes" defaultValue={initial?.notes ?? ''} />
        </Field>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" name="budget_fit" value="1" className="rounded border-slate-300" /> Budget fit confirmed
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" name="decision_maker_identified" value="1" className="rounded border-slate-300" /> Decision maker identified
          </label>
        </div>
        <div className="flex gap-3">
          <SubmitButton busy={busy}>Create lead</SubmitButton>
          <button type="button" className="btn-secondary" onClick={() => router.back()}>Cancel</button>
        </div>
      </Form>
    </div>
  );
}
