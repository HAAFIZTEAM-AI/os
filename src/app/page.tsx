import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { seedIfEmpty } from '@/lib/seed';

export const dynamic = 'force-dynamic';

export default function Home() {
  seedIfEmpty();
  const ctx = getSessionContext();
  redirect(ctx ? '/dashboard' : '/login');
}
