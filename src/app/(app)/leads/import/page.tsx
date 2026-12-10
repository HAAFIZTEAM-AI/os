import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { ImportWizard } from '@/components/client/import-wizard';
import { PageHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.workspace) redirect('/login');
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Lead Finder / CSV Import"
        subtitle="Manual creation + CSV import for the MVP. No scraping, no paid lead databases — per the brief."
      />
      <ImportWizard />
    </div>
  );
}
