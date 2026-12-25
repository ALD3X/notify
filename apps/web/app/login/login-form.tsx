'use client';

import { useActionState } from 'react';
import { Field, FormError } from '@/components/form';
import { login } from '@/lib/session-actions';

/** Le compte local : un email, et un mot de passe propre au dashboard. */
export function LoginForm() {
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
        autoFocus
      />
      <Field
        id="password"
        label="Mot de passe"
        type="password"
        autoComplete="current-password"
        required
      />
      <FormError>{state?.error}</FormError>
      <button type="submit" disabled={pending}>
        {pending ? 'Connexion en cours' : 'Se connecter'}
      </button>
    </form>
  );
}
