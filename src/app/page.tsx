import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { seedIfEmpty } from '@/lib/seed';

export const dynamic = 'force-dynamic';

export default async function Home() {
  seedIfEmpty();
  const ctx = await getSessionContext();
  redirect(ctx ? '/dashboard' : '/login');
}
