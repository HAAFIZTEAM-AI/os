import type { ReactNode } from 'react';
import { cls, pretty } from '@/lib/format';

/** Server-safe presentational components. */

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'blue' | 'green' | 'amber' | 'rose' | 'navy' }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-700',
    blue: 'bg-brand-light text-brand-dark',
    green: 'bg-emerald-100 text-emerald-700',
    amber: 'bg-amber-100 text-amber-700',
    rose: 'bg-rose-100 text-rose-700',
    navy: 'bg-navy text-white',
  };
  return <span className={cls('badge', tones[tone])}>{children}</span>;
}

export function statusTone(status: string): 'slate' | 'blue' | 'green' | 'amber' | 'rose' | 'navy' {
  switch (status) {
    case 'won': case 'approved': case 'paid': case 'active': case 'done': case 'confirmed': case 'sent':
      return 'green';
    case 'lost': case 'rejected': case 'overdue': case 'cancelled': case 'failed': case 'blocked':
      return 'rose';
    case 'qualified': case 'proposal': case 'pending_approval': case 'onboarding': case 'viewed':
      return 'blue';
    case 'new': case 'contacted': case 'draft': case 'scheduled': case 'open': case 'unpaid':
      return 'amber';
    default:
      return 'slate';
  }
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone(status)}>{pretty(status)}</Badge>;
}

export function StatCard({ label, value, sub, tone = 'default' }: {
  label: string; value: ReactNode; sub?: ReactNode; tone?: 'default' | 'brand' | 'navy';
}) {
  return (
    <div className={cls(
      'card p-4',
      tone === 'navy' && 'bg-navy text-white',
      tone === 'brand' && 'bg-brand text-white',
    )}>
      <div className={cls('text-xs font-semibold uppercase tracking-wide', tone === 'default' ? 'text-slate-500' : 'text-white/70')}>
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold">{value}</div>
      {sub ? <div className={cls('mt-1 text-xs', tone === 'default' ? 'text-slate-400' : 'text-white/70')}>{sub}</div> : null}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="text-sm font-semibold text-navy">{title}</div>
      {hint ? <div className="max-w-md text-sm text-slate-400">{hint}</div> : null}
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-navy">{title}</h1>
        {subtitle ? <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function ProgressBar({ value, max = 100 }: { value: number; max?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="h-2 w-full rounded-full bg-slate-100" role="progressbar" aria-valuenow={value} aria-valuemax={max}>
      <div className="h-2 rounded-full bg-brand" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Card({ title, actions, children, className }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={cls('card', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          {title ? <h2 className="text-sm font-bold text-navy">{title}</h2> : <span />}
          {actions}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}
