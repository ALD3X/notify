'use client';

import { useState, useTransition } from 'react';
import { Field, FormError, keepValues } from '@/components/form';
import { saveRole } from '@/lib/role-actions';
import type { Role } from '@/lib/types';
import { RightsGrid } from './rights-grid';

interface Props {
  apps: string[];
  /** Absent quand on crée un rôle. */
  role?: Role;
}

/** Le nom d'un rôle et ses droits, app par app. */
export function RoleForm({ apps, role }: Props) {
  const [name, setName] = useState(role?.name ?? '');
  const [admin, setAdmin] = useState(role?.admin ?? false);
  const [permissions, setPermissions] = useState(role?.permissions ?? []);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      const result = await saveRole(role?.id, { name, admin, permissions });
      setError(result.error);
      setSaved(Boolean(result.saved));
    });
  }

  return (
    <form action={save} onReset={keepValues} className="form wide">
      <Field
        id="name"
        label="Nom"
        placeholder="Support boutique"
        maxLength={60}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setSaved(false);
        }}
        autoComplete="off"
        required
        autoFocus={!role}
      />
      <label className="pick">
        <input
          type="checkbox"
          checked={admin}
          onChange={(e) => {
            setAdmin(e.target.checked);
            setSaved(false);
          }}
        />
        <span>
          <strong>Administration</strong>
          <small>
            Ouvre la gestion des personnes et des rôles, et donne tous les droits sur toutes
            les apps.
          </small>
        </span>
      </label>

      {!admin && (
        <RightsGrid
          apps={apps}
          permissions={permissions}
          onChange={(next) => {
            setPermissions(next);
            setSaved(false);
          }}
        />
      )}

      <FormError>{error}</FormError>
      <div className="submit">
        <button type="submit" disabled={pending}>
          {role ? 'Enregistrer' : 'Créer le rôle'}
        </button>
        <span role="status">{saved && !pending && 'Enregistré.'}</span>
      </div>
    </form>
  );
}
