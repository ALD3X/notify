import type { Metadata } from 'next';
import { PageHeader } from '@/components/page';
import { NOTIFY_URL } from '@/lib/api';
import { NewAppForm } from './new-app-form';

export const metadata: Metadata = { title: 'Ajouter une app' };

export default function NewAppPage() {
  return (
    <>
      <PageHeader
        title="Ajouter une app"
        description="Elle reçoit une clé d'accès, puis vous écrivez ses messages."
      />
      <NewAppForm notifyUrl={NOTIFY_URL} />
    </>
  );
}
