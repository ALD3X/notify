'use client';

import { useActionState } from 'react';
import { Field, FormError, NewPassword } from '@/components/form';
import { changePassword } from '@/lib/account-actions';

export function PasswordForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(changePassword, {});
  return (
    <form action={action} className="form">
      {/* Pour que le gestionnaire de mots de passe sache de quel compte il s'agit. */}
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <Field
        id="current"
        label="Mot de passe actuel"
        type="password"
        autoComplete="current-password"
        required
      />
      <NewPassword label="Nouveau mot de passe" />
      <FormError>{state.error}</FormError>
      <div className="submit">
        <button type="submit" disabled={pending}>
          Changer le mot de passe
        </button>
        <span role="status">{state.saved && !pending && 'Mot de passe changé.'}</span>
      </div>
    </form>
  );
}
