import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDateTime } from '@/lib/format';
import { Card, EmptyState, PageHeader, StatusBadge } from '@/components/ui';
import { PatchButton } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function AuditsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const audits = all<{
    id: string; website_url: string; status: string; ai_model: string; created_at: string;
    observations_json: string; recommendations_json: string; outreach_angle: string | null;
    company_name: string; lead_id: string;
  }>(
    `SELECT a.*, l.company_name FROM audits a JOIN leads l ON l.id = a.lead_id
     WHERE a.workspace_id = ? ORDER BY a.created_at DESC`, ws.id);

  return (
    <div>
      <PageHeader
        title="AI Research & Website Audit"
        subtitle="Every audit is a draft with source labels until a salesperson approves it. No fabricated metrics — ever."
      />
      {audits.length === 0 ? (
        <EmptyState
          title="No audits yet"
          hint="Open a lead and click “Generate AI Audit”. You can add verified observations from the live website first."
          action={<Link href="/leads" className="btn-primary mt-2">Go to leads</Link>}
        />
      ) : (
        <div className="space-y-4">
          {audits.map((a) => {
            const observations = JSON.parse(a.observations_json) as { section: string; finding: string; source_label: string }[];
            const recommendations = JSON.parse(a.recommendations_json) as { title: string; detail: string; service: string }[];
            return (
              <Card
                key={a.id}
                title={<><Link href={`/leads/${a.lead_id}`} className="hover:text-brand">{a.company_name}</Link> <span className="font-normal text-slate-400">· {a.website_url} · {a.ai_model} · {fmtDateTime(a.created_at, ws.timezone)}</span></>}
                actions={
                  <div className="flex items-center gap-2">
                    <StatusBadge status={a.status} />
                    {a.status === 'draft' && (
                      <>
                        <PatchButton endpoint={`/api/audits/${a.id}`} body={{ status: 'approved' }} label="Approve" className="btn-primary py-1 text-xs" />
                        <PatchButton endpoint={`/api/audits/${a.id}`} body={{ status: 'rejected' }} label="Reject" className="btn-secondary py-1 text-xs" />
                      </>
                    )}
                  </div>
                }
              >
                <div className="grid gap-2 md:grid-cols-2">
                  <div className="space-y-2">
                    {observations.map((o, i) => (
                      <div key={i} className="rounded-lg bg-slate-50 p-2.5">
                        <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{o.section}</div>
                        <div className="mt-0.5 text-sm text-slate-700">{o.finding}</div>
                        <div className="mt-1 text-[11px] italic text-slate-400">{o.source_label}</div>
                      </div>
                    ))}
                  </div>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Recommendations</div>
                    <ul className="mt-1 space-y-1.5">
                      {recommendations.map((r, i) => (
                        <li key={i} className="text-sm text-slate-700">
                          <strong>{r.title}</strong> — {r.detail} <span className="badge bg-brand-light text-brand-dark">{r.service}</span>
                        </li>
                      ))}
                    </ul>
                    {a.outreach_angle && (
                      <div className="mt-3 rounded-lg border border-brand/30 bg-brand-light/40 p-2.5">
                        <div className="text-xs font-bold uppercase tracking-wide text-brand-dark">Outreach angle</div>
                        <div className="mt-0.5 text-sm text-slate-700">{a.outreach_angle}</div>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
