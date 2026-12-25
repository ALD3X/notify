'use client';

import { useActionState, useState } from 'react';
import { Field, FormError, keepValues } from '@/components/form';
import { Link } from '@/components/link';
import { invite } from '@/lib/account-actions';
import type { LoginOptions, Role } from '@/lib/types';
import { AccessLink } from '../access-link';
import { RolePicker } from '../role-picker';

interface Props extends LoginOptions {
  roles: Role[];
  timezone: string;
}

export function InviteForm({ roles, timezone, sso, passwords }: Props) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [state, action, pending] = useActionState(invite.bind(null, chosen), {});

  if (state.link) {
    return (
      <>
        <AccessLink link={state.link} timezone={timezone} sso={sso} passwords={passwords} />
        <p className="actions">
          <Link href="/admin/users" className="button secondary">
            Voir toutes les personnes
          </Link>
        </p>
      </>
    );
  }

  return (
    <form action={action} onReset={keepValues} className="form wide">
      <Field
        id="email"
        label="Email"
        type="email"
        placeholder="prenom.nom@dvgroup.fr"
        autoComplete="off"
        required
        autoFocus
      />
      <RolePicker roles={roles} value={chosen} onChange={setChosen} />
      <FormError>{state.error}</FormError>
      <button type="submit" disabled={pending}>
        {pending ? 'Création en cours' : passwords ? "Créer le lien d'invitation" : "Donner l'accès"}
      </button>
    </form>
  );
}
