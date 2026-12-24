import type { Metadata } from 'next';
import { PageHeader, Panel } from '@/components/page';
import { RightsTable } from '@/components/rights-table';
import { getApps, getSession } from '@/lib/api';
import { PasswordForm } from './password-form';

export const metadata: Metadata = { title: 'Votre compte' };

export default async function AccountPage() {
  const [apps, { email, admin }] = await Promise.all([getApps(), getSession()]);
  return (
    <>
      <PageHeader title="Votre compte" description={email} />
      <Panel title="Vos droits">
        {admin ? (
          <p>Vous êtes administrateur : tout vous est ouvert.</p>
        ) : apps.length ? (
          <RightsTable
            label="Vos droits"
            permissions={apps.map(({ id, rights }) => ({ app: id, read: true, ...rights }))}
          />
        ) : (
          <p>Vos rôles ne montrent rien pour l&apos;instant. Demandez à un administrateur.</p>
        )}
      </Panel>
      <Panel
        title="Mot de passe"
        description="En changer déconnecte vos autres appareils, pas celui-ci."
      >
        <PasswordForm email={email} />
      </Panel>
    </>
  );
}
