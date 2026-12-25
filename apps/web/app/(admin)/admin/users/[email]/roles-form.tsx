'use client';

import { useState, useTransition } from 'react';
import { FormError, keepValues } from '@/components/form';
import { saveRoles } from '@/lib/account-actions';
import type { Role } from '@/lib/types';
import { RolePicker } from '../role-picker';

interface Props {
  email: string;
  roles: Role[];
  /** Identifiants de ses rôles actuels. */
  current: string[];
  /** Ceux que lui donne un groupe de l'entreprise : ils changent chez le fournisseur. */
  byGroup: string[];
}

export function RolesForm({ email, roles, current, byGroup }: Props) {
  const [chosen, setChosen] = useState(current);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const dirty = [...chosen].sort().join() !== [...current].sort().join();

  function save() {
    startTransition(async () => {
      const res = await saveRoles(email, chosen.filter((id) => !byGroup.includes(id)));
      setError(res.ok ? undefined : res.error);
      setSaved(res.ok);
    });
  }

  return (
    <form action={save} onReset={keepValues} className="form wide">
      <RolePicker roles={roles} value={chosen} onChange={setChosen} locked={byGroup} />
      <FormError>{error}</FormError>
      <div className="submit">
        <button type="submit" disabled={pending || !dirty}>
          Enregistrer
        </button>
        <span role="status">{saved && !dirty && !pending && 'Enregistré.'}</span>
      </div>
    </form>
  );
}
