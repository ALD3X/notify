import { RightsTable } from '@/components/rights-table';
import { combine, describeRole } from '@/lib/rights';
import type { Role } from '@/lib/types';

interface Props {
  roles: Role[];
  /** Identifiants des rôles cochés. */
  value: string[];
  onChange: (roles: string[]) => void;
  /** Donnés par un groupe de l'entreprise : on ne les retire pas d'ici. */
  locked?: string[];
}

/** Les rôles à donner, et ce qu'ils permettent une fois réunis. */
export function RolePicker({ roles, value, onChange, locked = [] }: Props) {
  const { admin, permissions } = combine(roles.filter((role) => value.includes(role.id)));

  return (
    <>
      <fieldset className="picks">
        <legend>Rôles</legend>
        {roles.map((role) => (
          <label key={role.id} className="pick">
            <input
              type="checkbox"
              checked={value.includes(role.id)}
              disabled={locked.includes(role.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, role.id]
                    : value.filter((id) => id !== role.id),
                )
              }
            />
            <span>
              <strong>{role.name}</strong>
              <small>
                {describeRole(role)}
                {locked.includes(role.id) && ". Donné par un groupe de l'entreprise"}
              </small>
            </span>
          </label>
        ))}
      </fieldset>
      <section className="effect" aria-live="polite">
        <h3>Ce que cette personne pourra faire</h3>
        {admin ? (
          <p>Tout, sur toutes les apps, et gérer les personnes et les rôles.</p>
        ) : permissions.length ? (
          <RightsTable label="Droits de cette personne" permissions={permissions} />
        ) : (
          <p>Rien : sans droit sur une app, elle ne voit aucune page.</p>
        )}
      </section>
    </>
  );
}
