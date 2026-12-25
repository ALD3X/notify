'use client';

import { useActionState } from 'react';
import { Field, FormError } from '@/components/form';
import { login } from '@/lib/session-actions';

/** secondary : le compte de l'entreprise est proposé d'abord. */
export function LoginForm({ secondary = false }: { secondary?: boolean }) {
  const [state, action, pending] = useActionState(login, null);

  return (
    <form action={action} className="form">
      <Field
        id="email"
        label="Email"
        type="email"
        autoComplete="username"
        defaultValue={state?.email}
        required
        autoFocus={!secondary}
      />
      <Field
        id="password"
        label="Mot de passe"
        type="password"
        autoComplete="current-password"
        required
      />
      <FormError>{state?.error}</FormError>
      <button type="submit" className={secondary ? 'secondary' : undefined} disabled={pending}>
        {pending ? 'Connexion en cours' : 'Se connecter'}
      </button>
    </form>
  );
}
