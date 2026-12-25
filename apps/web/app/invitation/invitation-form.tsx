'use client';

import { useEffect, useState } from 'react';
import { SsoLink } from '@/app/login/sso-link';
import { Field, FormError, NewPassword } from '@/components/form';
import { Link } from '@/components/link';
import { acceptInvitation, type Invited, readInvitation } from '@/lib/session-actions';
import { useFormAction } from '@/lib/use-form-action';

/** sso : le nom du compte d'entreprise, s'il peut remplacer le mot de passe. */
export function InvitationForm({ sso }: { sso: string | null }) {
  const [token, setToken] = useState('');
  const [invited, setInvited] = useState<Invited>();
  const [state, action, pending] = useFormAction((form) => acceptInvitation(token, form), {});

  // Le jeton est après le # de l'adresse : seul le navigateur le connaît.
  useEffect(() => {
    const token = location.hash.slice(1);
    setToken(token);
    readInvitation(token).then(setInvited);
  }, []);

  if (!invited) return <p>Vérification du lien.</p>;
  if ('error' in invited) {
    return (
      <>
        <p role="alert">{invited.error}</p>
        <p>
          <Link href="/login">Se connecter</Link>
        </p>
      </>
    );
  }
  return (
    <>
      <form action={action} className="form">
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="username"
          value={invited.email}
          readOnly
        />
        <NewPassword label="Mot de passe" autoFocus />
        <FormError>{state.error}</FormError>
        <button type="submit" disabled={pending}>
          {pending ? 'Connexion en cours' : 'Enregistrer et se connecter'}
        </button>
      </form>
      {sso && (
        <>
          <p className="or">ou, sans mot de passe à retenir</p>
          <SsoLink name={sso} secondary />
        </>
      )}
    </>
  );
}
