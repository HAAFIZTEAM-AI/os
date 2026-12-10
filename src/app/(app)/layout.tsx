import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { getSessionContext } from '@/lib/auth';
import { seedIfEmpty } from '@/lib/seed';
import { Shell } from '@/components/shell';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: ReactNode }) {
  await seedIfEmpty();
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');

  return (
    <Shell userName={ctx.user.name} userEmail={ctx.user.email} role={ctx.role}>
      {children}
    </Shell>
  );
}
