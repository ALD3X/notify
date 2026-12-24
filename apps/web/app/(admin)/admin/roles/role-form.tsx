'use client';

import { useState, useTransition } from 'react';
import { Field, FormError, keepValues } from '@/components/form';
import { Table } from '@/components/table';
import { saveRole } from '@/lib/account-actions';
import { RIGHTS } from '@/lib/rights';
import type { Permission, Right, Role } from '@/lib/types';

interface Props {
  apps: string[];
  /** Absent quand on crée un rôle. */
  role?: Role;
}

const none = (app: string | null): Permission => ({
  app,
  read: false,
  write: false,
  delete: false,
});

/** Le nom d'un rôle et ses droits, app par app. */
export function RoleForm({ apps, role }: Props) {
  const [name, setName] = useState(role?.name ?? '');
  const [admin, setAdmin] = useState(role?.admin ?? false);
  const [permissions, setPermissions] = useState(role?.permissions ?? []);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const of = (app: string | null) => permissions.find((p) => p.app === app) ?? none(app);
  const everywhere = of(null);

  function toggle(app: string | null, right: Right, on: boolean) {
    const next = { ...of(app), [right]: on };
    // Modifier ou supprimer sans lire n'aurait pas de sens.
    if (on) next.read = true;
    else if (right === 'read') Object.assign(next, none(app));
    const others = permissions.filter((p) => p.app !== app);
    setPermissions(next.read ? [...others, next] : others);
    setSaved(false);
  }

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
        <div>
          <Table label="Droits par app" className="rights">
            <thead>
              <tr>
                <th>App</th>
                {RIGHTS.map((right) => (
                  <th key={right.id}>{right.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[null, ...apps].map((app) => (
                <tr key={app} data-all={app === null || undefined}>
                  <th scope="row">
                    {app ?? (
                      <>
                        Toutes les apps <small>Y compris les prochaines</small>
                      </>
                    )}
                  </th>
                  {RIGHTS.map((right) => {
                    // Déjà donné par la première ligne : rien à choisir ici.
                    const inherited = app !== null && everywhere[right.id];
                    return (
                      <td key={right.id}>
                        <label>
                          <input
                            type="checkbox"
                            aria-label={`${right.name}, ${app ?? 'toutes les apps'}`}
                            checked={inherited || of(app)[right.id]}
                            disabled={inherited}
                            onChange={(e) => toggle(app, right.id, e.target.checked)}
                          />
                        </label>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </Table>
          <dl className="covers">
            {RIGHTS.map((right) => (
              <div key={right.id}>
                <dt>{right.name}</dt>
                <dd>{right.covers}.</dd>
              </div>
            ))}
          </dl>
        </div>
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
