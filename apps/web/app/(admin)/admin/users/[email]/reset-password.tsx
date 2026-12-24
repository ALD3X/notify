'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { type InviteState, resetPassword } from '@/lib/account-actions';
import { AccessLink } from '../access-link';

interface Props {
  email: string;
  active: boolean;
  timezone: string;
}

export function ResetPassword({ email, active, timezone }: Props) {
  const [state, setState] = useState<InviteState>({});
  const [pending, startTransition] = useTransition();

  function reset() {
    if (active && !confirm(`Couper le mot de passe actuel de ${email} ?`)) return;
    startTransition(async () => setState(await resetPassword(email)));
  }

  if (state.link) return <AccessLink link={state.link} timezone={timezone} />;
  return (
    <>
      <button type="button" className="secondary" disabled={pending} onClick={reset}>
        Créer un nouveau lien
      </button>
      <FormError>{state.error}</FormError>
    </>
  );
}
