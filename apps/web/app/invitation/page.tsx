import type { Metadata } from 'next';
import { SsoLink } from '@/app/login/sso-link';
import { getLoginOptions } from '@/lib/api';
import { InvitationForm } from './invitation-form';

export const metadata: Metadata = { title: 'Invitation' };

export default async function InvitationPage() {
  const { sso, passwords } = await getLoginOptions();
  return (
    <main className="login">
      <div className="brand">
        <strong>Notifications</strong>
        <span>DVGroup</span>
      </div>
      <section className="panel">
        <h1>{passwords ? 'Choisissez votre mot de passe' : 'Votre accès est prêt'}</h1>
        {sso && !passwords ? <SsoLink name={sso} /> : <InvitationForm sso={sso} />}
      </section>
    </main>
  );
}
