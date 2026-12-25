'use client';

import { useActionState } from 'react';
import { CodeField } from '@/components/code-field';
import { FormError } from '@/components/form';
import { loginWithCode } from '@/lib/session-actions';

export function CodeForm() {
  const [state, action, pending] = useActionState(loginWithCode, {});
  return (
    <form action={action} className="form">
      <CodeField
        hint="Téléphone perdu ? Donnez un de vos codes de secours. Sinon, demandez à un administrateur de réinitialiser votre accès."
        autoFocus
      />
      <FormError>{state.error}</FormError>
      <button type="submit" disabled={pending}>
        {pending ? 'Connexion en cours' : 'Se connecter'}
      </button>
    </form>
  );
}
