import type { Metadata } from 'next';
import { InvitationForm } from './invitation-form';

export const metadata: Metadata = { title: 'Invitation' };

export default function InvitationPage() {
  return (
    <main className="login">
      <div className="brand">
        <strong>Notifications</strong>
        <span>DVGroup</span>
      </div>
      <section className="panel">
        <h1>Choisissez votre mot de passe</h1>
        <InvitationForm />
      </section>
    </main>
  );
}
