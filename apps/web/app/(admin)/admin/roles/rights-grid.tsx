import { Table } from '@/components/table';
import { RIGHTS } from '@/lib/rights';
import type { Permission, Right } from '@/lib/types';

const none = (app: string | null): Permission => ({
  app,
  read: false,
  write: false,
  delete: false,
});

interface Props {
  apps: string[];
  permissions: Permission[];
  onChange: (permissions: Permission[]) => void;
}

/** Une ligne par app, une case par droit. La première ligne vaut pour toutes. */
export function RightsGrid({ apps, permissions, onChange }: Props) {
  const of = (app: string | null) => permissions.find((p) => p.app === app) ?? none(app);
  const everywhere = of(null);

  function toggle(app: string | null, right: Right, on: boolean) {
    const next = { ...of(app), [right]: on };
    // Modifier ou supprimer sans lire n'aurait pas de sens.
    if (on) next.read = true;
    else if (right === 'read') Object.assign(next, none(app));
    const others = permissions.filter((p) => p.app !== app);
    onChange(next.read ? [...others, next] : others);
  }

  return (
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
  );
}
