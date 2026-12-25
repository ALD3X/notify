import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/api';
import { logout } from '@/lib/session-actions';
import { Enroll } from './enroll';

export const metadata: Metadata = { title: 'Double authentification' };

/** Un administrateur l'impose : le dashboard ne s'ouvre pas avant. */
export default async function EnrollPage() {
  const { twoFactor, email } = await getSession();
  if (!twoFactor.mustEnroll) redirect('/');
  return (
    <main className="login">
      <div className="brand">
        <strong>Notifications</strong>
        <span>DVGroup</span>
      </div>
      <section className="panel">
        <h1>Protégez votre compte</h1>
        <p>
          En plus du mot de passe, {email} se connecte avec un code donné par son téléphone. À
          régler une seule fois, en deux minutes.
        </p>
        <Enroll />
        <form action={logout} className="other-way">
          <button type="submit" className="quiet">
            Se déconnecter
          </button>
        </form>
      </section>
    </main>
  );
}
