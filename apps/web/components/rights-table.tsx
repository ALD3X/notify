import { Check } from 'lucide-react';
import { Table } from '@/components/table';
import { RIGHTS } from '@/lib/rights';
import type { Permission } from '@/lib/types';

interface Props {
  label: string;
  permissions: Permission[];
}

/** Ce que des droits permettent, app par app, en lecture seule. */
export function RightsTable({ label, permissions }: Props) {
  return (
    <Table label={label} className="rights">
      <thead>
        <tr>
          <th>App</th>
          {RIGHTS.map(({ id, name }) => (
            <th key={id}>{name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {permissions.map((p) => (
          <tr key={p.app} data-all={p.app === null || undefined}>
            <th scope="row">
              {p.app ?? (
                <>
                  Toutes les apps <small>Y compris les prochaines</small>
                </>
              )}
            </th>
            {RIGHTS.map(({ id }) => (
              <td key={id}>{p[id] ? <Check aria-label="Oui" /> : <span aria-label="Non">–</span>}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
