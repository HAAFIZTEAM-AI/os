'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from './kit';
import { money, pretty } from '@/lib/format';

interface DealCard {
  id: string; title: string; company_name: string; amount: number; currency: string;
  stage: string; probability: number; expected_close_date: string | null; owner_name: string | null;
}

/**
 * Drag-and-drop kanban pipeline. HTML5 DnD (no extra deps).
 * Dropping a card PATCHes the deal stage; every move is written to the activity timeline
 * server-side. Won deals trigger the onboarding automation.
 */
export function KanbanBoard({ stages, deals, timezone }: {
  stages: { name: string; kind: string }[]; deals: DealCard[]; timezone: string;
}) {
  const router = useRouter();
  const [dragging, setDragging] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function drop(stage: string) {
    if (!dragging) return;
    const deal = deals.find((d) => d.id === dragging);
    setOverStage(null);
    setDragging(null);
    if (!deal || deal.stage === stage) return;
    setBusy(true);
    const res = await api(`/api/deals/${deal.id}`, 'PATCH', {
      stage,
      probability: stage === 'Won' ? 100 : stage === 'Lost' ? 0 : undefined,
    });
    setBusy(false);
    if (!res.ok) alert(res.error || 'Move failed');
    router.refresh();
  }

  return (
    <div className={busy ? 'opacity-60' : ''}>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {stages.map((stage) => {
          const cards = deals.filter((d) => d.stage === stage.name);
          const value = cards.reduce((acc, d) => acc + d.amount, 0);
          return (
            <div
              key={stage.name}
              className={`flex w-64 shrink-0 flex-col rounded-xl border ${overStage === stage.name ? 'border-brand bg-brand-light/40' : 'border-slate-200'} bg-slate-50/70`}
              onDragOver={(e) => { e.preventDefault(); setOverStage(stage.name); }}
              onDragLeave={() => setOverStage((s) => (s === stage.name ? null : s))}
              onDrop={(e) => { e.preventDefault(); void drop(stage.name); }}
            >
              <div className="flex items-center justify-between px-3 py-2.5">
                <div className="text-xs font-bold text-navy">{stage.name}</div>
                <div className="text-[10px] font-semibold text-slate-400">{cards.length} · {money(value, cards[0]?.currency || 'GBP')}</div>
              </div>
              <div className="flex-1 space-y-2 px-2 pb-3">
                {cards.map((d) => (
                  <div
                    key={d.id}
                    draggable
                    onDragStart={() => setDragging(d.id)}
                    onDragEnd={() => { setDragging(null); setOverStage(null); }}
                    className={`cursor-grab rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm transition-shadow hover:shadow ${dragging === d.id ? 'ring-2 ring-brand' : ''}`}
                  >
                    <div className="text-xs font-semibold text-navy">{d.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{d.company_name}</div>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs font-bold text-navy">{money(d.amount, d.currency)}</span>
                      <span className="badge bg-slate-100 text-slate-500">{d.probability}%</span>
                    </div>
                    {d.expected_close_date && (
                      <div className="mt-1 text-[10px] text-slate-400">close {d.expected_close_date}</div>
                    )}
                  </div>
                ))}
                {cards.length === 0 && (
                  <div className="rounded-lg border border-dashed border-slate-200 px-2 py-4 text-center text-[11px] text-slate-400">
                    Drop deals here
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-slate-400">
        Drag cards between stages to update deals. Stage changes are recorded in the activity timeline.
        Dropping into “Won” creates the client onboarding checklist via automation (once).
      </p>
    </div>
  );
}
