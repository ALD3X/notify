'use client';

import { useActionState, useState } from 'react';
import { Field, FormError } from '@/components/form';
import { Link } from '@/components/link';
import { invite } from '@/lib/account-actions';
import type { Role } from '@/lib/types';
import { AccessLink } from '../access-link';
import { RolePicker } from '../role-picker';

export function InviteForm({ roles, timezone }: { roles: Role[]; timezone: string }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [state, action, pending] = useActionState(invite.bind(null, chosen), {});

  if (state.link) {
    return (
      <>
        <AccessLink link={state.link} timezone={timezone} />
        <p className="actions">
          <Link href="/admin/users" className="button secondary">
            Voir toutes les personnes
          </Link>
        </p>
      </>
    );
  }

  return (
    <form action={action} className="form wide">
      <Field
        id="email"
        label="Email"
        type="email"
        placeholder="prenom.nom@dvgroup.fr"
        defaultValue={state.email}
        autoComplete="off"
        required
        autoFocus
      />
      <RolePicker roles={roles} value={chosen} onChange={setChosen} />
      <FormError>{state.error}</FormError>
      <button type="submit" disabled={pending}>
        {pending ? 'Création en cours' : "Créer le lien d'invitation"}
      </button>
    </form>
  );
}
