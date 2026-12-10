import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { LeadForm } from '@/components/client/lead-form';
import { PageHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function NewLeadPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Add a new lead" subtitle="Company + primary contact. Duplicate detection runs on save (domain + email)." />
      <LeadForm />
    </div>
  );
}
