'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { type InviteState, resetPassword } from '@/lib/account-actions';
import type { LoginOptions, User } from '@/lib/types';
import { AccessLink } from '../access-link';

interface Props extends LoginOptions {
  user: User;
  timezone: string;
}

export function ResetPassword({ user, timezone, sso, passwords }: Props) {
  const { email, active } = user;
  const [state, setState] = useState<InviteState>({});
  const [pending, startTransition] = useTransition();

  function reset() {
    if (active && !confirm(`Fermer les sessions de ${email} et réinitialiser son accès ?`)) return;
    startTransition(async () => setState(await resetPassword(email)));
  }

  if (state.link) {
    return <AccessLink link={state.link} timezone={timezone} sso={sso} passwords={passwords} />;
  }
  if (!passwords && !user.sso) return null; // rien n'est relié à cet accès
  return (
    <>
      <button type="button" className="secondary" disabled={pending} onClick={reset}>
        {passwords ? 'Créer un nouveau lien' : 'Réinitialiser cet accès'}
      </button>
      <FormError>{state.error}</FormError>
    </>
  );
}
