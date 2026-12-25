import { KeyRound } from 'lucide-react';
import type { Metadata } from 'next';
import { Link } from '@/components/link';
import { getLoginOptions } from '@/lib/api';
import { LoginForm } from './login-form';
import { SsoLink } from './sso-link';

export const metadata: Metadata = { title: 'Connexion' };

/** Pourquoi le compte de l'entreprise n'a pas ouvert le dashboard. */
const refusals: Record<string, string> = {
  canceled: 'Vous avez arrêté la connexion. Recommencez quand vous voulez.',
  failed: "La connexion n'a pas abouti. Recommencez.",
  outside: "Ce compte n'est pas un compte de l'entreprise.",
  unknown: "Votre compte n'a pas accès à ce dashboard. Demandez à un administrateur de vous inviter.",
  taken:
    'Cette adresse était celle d’une autre personne. Demandez à un administrateur de réinitialiser cet accès.',
  down: 'La connexion avec ce compte est indisponible. Réessayez dans un instant.',
};

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const [{ sso, passwords }, { refus, compte }] = await Promise.all([getLoginOptions(), searchParams]);
  const refusal = typeof refus === 'string' && Object.hasOwn(refusals, refus) && refusals[refus];
  // Une adresse, et pas un état du navigateur : le choix marche ainsi sans JavaScript.
  const local = passwords && (!sso || compte === 'local');
  return (
    <main className="login">
      <div className="brand">
        <strong>Notifications</strong>
        <span>DVGroup</span>
      </div>
      <section className="panel">
        <h1>Connectez-vous</h1>
        <p>Les statistiques, les accès et les messages de vos apps.</p>
        {refusal && (
          <p role="alert" className="form-error">
            {refusal}
          </p>
        )}
        {local ? (
          <>
            <LoginForm />
            {sso && (
              <p className="other-way">
                <Link href="/login">Se connecter autrement</Link>
              </p>
            )}
          </>
        ) : (
          <div className="ways">
            {sso && <SsoLink name={sso} />}
            {passwords && (
              <Link href="/login?compte=local" className="button secondary">
                <KeyRound aria-hidden />
                Se connecter avec un compte local
              </Link>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
