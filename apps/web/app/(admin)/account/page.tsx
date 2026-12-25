import type { Metadata } from 'next';
import { PageHeader, Panel } from '@/components/page';
import { RightsTable } from '@/components/rights-table';
import { getAlertDevices, getApps, getSession } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Devices } from './devices';
import { PasswordForm } from './password-form';
import { TwoFactor } from './two-factor';

export const metadata: Metadata = { title: 'Votre compte' };

export default async function AccountPage() {
  const [apps, session, { publicKey, devices }] = await Promise.all([
    getApps(),
    getSession(),
    getAlertDevices(),
  ]);
  const { email, admin, timezone, sso, password, twoFactor } = session;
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
      {publicKey && (
        <Panel
          title="Alertes par push"
          description="Sur chaque ordinateur ou téléphone où vous voulez être prévenu. Un administrateur choisit de quoi."
        >
          <Devices
            publicKey={publicKey}
            devices={devices.map(({ id, name, addedAt }) => ({
              id,
              name,
              added: formatDateTime(addedAt, timezone),
            }))}
          />
        </Panel>
      )}
      {password && (
        <Panel
          title="Double authentification"
          description="Un code de votre téléphone, en plus du mot de passe : le voler ne suffit plus pour entrer."
        >
          <TwoFactor {...twoFactor} />
        </Panel>
      )}
      {password ? (
        <Panel
          title="Mot de passe"
          description="En changer déconnecte vos autres appareils, pas celui-ci."
        >
          <PasswordForm email={email} />
        </Panel>
      ) : (
        <Panel title="Connexion">
          {sso ? (
            <p>Vous vous connectez avec {sso}, sans mot de passe propre à ce dashboard.</p>
          ) : (
            <p>
              Vous n&apos;avez pas de mot de passe, et le compte de l&apos;entreprise n&apos;ouvre
              plus ce dashboard. Demandez un lien à un administrateur avant de vous déconnecter.
            </p>
          )}
        </Panel>
      )}
    </>
  );
}
