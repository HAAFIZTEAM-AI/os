'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { api } from './client/kit';
import { cls } from '@/lib/format';

const NAV_SECTIONS: { label: string; items: { href: string; label: string }[] }[] = [
  {
    label: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Dashboard' },
      { href: '/pipeline', label: 'Sales Pipeline' },
      { href: '/tasks', label: 'Follow-ups / Tasks' },
      { href: '/meetings', label: 'Calendar / Meetings' },
    ],
  },
  {
    label: 'Sales',
    items: [
      { href: '/leads', label: 'Leads / Contacts' },
      { href: '/leads/import', label: 'Lead Finder / Import' },
      { href: '/audits', label: 'AI Research & Audit' },
      { href: '/outreach', label: 'Outreach Center' },
      { href: '/proposals', label: 'Proposals' },
    ],
  },
  {
    label: 'Delivery & Finance',
    items: [
      { href: '/clients', label: 'Clients / Onboarding' },
      { href: '/invoices', label: 'Invoices / Payments' },
      { href: '/reports', label: 'Reports' },
    ],
  },
  {
    label: 'Admin',
    items: [
      { href: '/settings', label: 'Settings' },
      { href: '/settings/automations', label: 'Automations' },
    ],
  },
];

export function Shell({ children, userName, userEmail, role }: {
  children: ReactNode; userName: string; userEmail: string; role: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  async function logout() {
    await api('/api/auth/logout', 'POST', {});
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col bg-navy lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-sm font-black text-white">G</div>
          <div>
            <div className="text-sm font-bold text-white">Growzenix SalesOS</div>
            <div className="text-[10px] uppercase tracking-widest text-slate-400">Sales Platform</div>
          </div>
        </div>
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-6">
          {NAV_SECTIONS.map((section) => (
            <div key={section.label}>
              <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                {section.label}
              </div>
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href) && item.href !== '/settings');
                  return (
                    <Link key={item.href} href={item.href} className={cls('nav-link', active && 'nav-link-active')}>
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
          {role === 'super_admin' && (
            <div>
              <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">Platform</div>
              <Link href="/admin/workspaces" className={cls('nav-link', pathname.startsWith('/admin') && 'nav-link-active')}>
                Workspaces (Super Admin)
              </Link>
            </div>
          )}
        </nav>
        <div className="border-t border-white/10 px-4 py-3">
          <button onClick={() => void logout()} className="nav-link w-full text-left">Sign out</button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur">
          <button
            className="btn-ghost lg:hidden"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Toggle navigation"
          >
            ☰
          </button>
          <div className="relative hidden flex-1 max-w-md sm:block">
            <input
              className="input pl-9"
              placeholder="Search leads, companies, deals…"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const q = (e.target as HTMLInputElement).value.trim();
                  router.push(q ? `/leads?q=${encodeURIComponent(q)}` : '/leads');
                }
              }}
            />
            <svg className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
            </svg>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <Link href="/tasks" className="btn-ghost text-xs">🔔 Tasks</Link>
            <div className="hidden text-right sm:block">
              <div className="text-xs font-semibold text-navy">{userName}</div>
              <div className="text-[10px] uppercase tracking-wide text-slate-400">{role.replace('_', ' ')}</div>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy text-xs font-bold text-white">
              {userName.split(' ').map((p) => p[0]).slice(0, 2).join('')}
            </div>
          </div>
        </header>

        {/* Mobile drawer */}
        {menuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-navy/50" onClick={() => setMenuOpen(false)} />
            <nav className="absolute inset-y-0 left-0 w-64 overflow-y-auto bg-navy px-3 py-5">
              {NAV_SECTIONS.map((section) => (
                <div key={section.label} className="mb-4">
                  <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">{section.label}</div>
                  {section.items.map((item) => (
                    <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)} className="nav-link">
                      {item.label}
                    </Link>
                  ))}
                </div>
              ))}
              <button onClick={() => void logout()} className="nav-link w-full text-left">Sign out</button>
            </nav>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
      </div>
    </div>
  );
}
