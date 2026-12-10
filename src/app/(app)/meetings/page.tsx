import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDateTime, relDays } from '@/lib/format';
import { Badge, Card, EmptyState, PageHeader, StatusBadge } from '@/components/ui';
import { DeleteButton, PatchSelect, QuickForm } from '@/components/client/crud';

export const dynamic = 'force-dynamic';

export default async function MeetingsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  const ws = ctx.workspace;

  const meetings = all<{
    id: string; title: string; start_at: string; attendee: string | null; meeting_link: string | null;
    booking_status: string; outcome: string | null; company_name: string | null; booking_link: string | null;
  }>(
    `SELECT m.*, l.company_name FROM meetings m LEFT JOIN leads l ON l.id = m.lead_id
     WHERE m.workspace_id = ? ORDER BY m.start_at DESC`, ws.id);
  const leads = all<{ id: string; company_name: string }>(
    'SELECT id, company_name FROM leads WHERE workspace_id = ? AND archived = 0 ORDER BY company_name', ws.id);
  const now = new Date().toISOString();
  const upcoming = meetings.filter((m) => m.start_at >= now && ['scheduled', 'confirmed'].includes(m.booking_status));
  const past = meetings.filter((m) => !upcoming.includes(m));

  return (
    <div>
      <PageHeader
        title="Calendar / Meetings"
        subtitle={`Times shown in ${ws.timezone}. Calendar sync is a later phase — meeting links & booking URLs are enough for the MVP.`}
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-5">
          <Card title={`Upcoming (${upcoming.length})`}>
            {upcoming.length === 0 ? <EmptyState title="No upcoming meetings" hint="Create one on the right." /> : (
              <ul className="space-y-2">
                {upcoming.map((m) => (
                  <li key={m.id} className="rounded-lg border border-slate-100 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-navy">{m.title}</div>
                        <div className="text-xs text-slate-400">
                          {m.company_name ?? '—'} · {m.attendee ?? 'no attendee'} · {fmtDateTime(m.start_at, ws.timezone)} ({relDays(m.start_at)})
                        </div>
                        {m.meeting_link && <a className="text-xs text-brand hover:underline" href={m.meeting_link} target="_blank" rel="noreferrer">{m.meeting_link}</a>}
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={m.booking_status} />
                        <PatchSelect
                          endpoint={`/api/meetings/${m.id}`}
                          field="booking_status"
                          value={m.booking_status}
                          label="Booking status"
                          options={[
                            { value: 'scheduled', label: 'Scheduled' },
                            { value: 'confirmed', label: 'Confirmed' },
                            { value: 'completed', label: 'Completed' },
                            { value: 'cancelled', label: 'Cancelled' },
                            { value: 'no_show', label: 'No show' },
                          ]}
                        />
                        <DeleteButton endpoint={`/api/meetings/${m.id}`} confirmText="Delete meeting?" />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Past meetings">
            {past.length === 0 ? <EmptyState title="No past meetings" /> : (
              <ul className="space-y-2">
                {past.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2">
                    <div>
                      <div className="text-sm font-medium text-navy">{m.title}</div>
                      <div className="text-xs text-slate-400">
                        {m.company_name ?? '—'} · {fmtDateTime(m.start_at, ws.timezone)}
                        {m.outcome ? ` · outcome: ${m.outcome}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={m.booking_status} />
                      <DeleteButton endpoint={`/api/meetings/${m.id}`} confirmText="Delete meeting?" />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card title="Schedule a meeting">
          <QuickForm
            endpoint="/api/meetings"
            className="space-y-3"
            fields={[
              { name: 'title', label: 'Title', required: true },
              { name: 'lead_id', label: 'Related lead', type: 'select', options: [{ value: '', label: '— none —' }, ...leads.map((l) => ({ value: l.id, label: l.company_name }))] },
              { name: 'start_at', label: 'Start', type: 'datetime-local', required: true },
              { name: 'attendee', label: 'Attendee' },
              { name: 'meeting_link', label: 'Meeting link', placeholder: 'https://meet.…' },
              { name: 'booking_link', label: 'Booking link', placeholder: 'https://cal.…' },
              { name: 'booking_status', label: 'Booking status', type: 'select', options: [
                { value: 'scheduled', label: 'Scheduled' },
                { value: 'confirmed', label: 'Confirmed (triggers automation)' },
              ] },
              { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            submitLabel="Create meeting"
            successMessage="Meeting created"
          />
          <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-500">
            Setting status to <strong>Confirmed</strong> fires the “Meeting booked” automation (deal stage + reminder task).
          </div>
        </Card>
      </div>
    </div>
  );
}
