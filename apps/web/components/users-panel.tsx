import { Link } from '@/components/link';
import { formatCount } from '@/lib/format';
import { formatDateTime } from '@/lib/format-date';
import { type Period, withQuery } from '@/lib/period';
import type { Stats } from '@/lib/types';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';

interface Props {
  stats: Stats;
  period: Period;
  withApp?: boolean;
}

/** Repère aussi une app qui s'emballe et envoie en boucle à la même personne. */
export function UsersPanel({ stats, period, withApp }: Props) {
  if (!stats.users.length) return null;
  return (
    <Panel title="Utilisateurs les plus notifiés">
      <Table label="Utilisateurs les plus notifiés">
        <thead>
          <tr>
            <th>Utilisateur</th>
            {withApp && <th>App</th>}
            <th className="num">Messages</th>
            <th className="num">Emails</th>
            <th className="num">Push</th>
            <th>Dernier</th>
          </tr>
        </thead>
        <tbody>
          {stats.users.map((u) => (
            <tr key={`${u.app} ${u.userId}`}>
              <td>
                <Link
                  href={withQuery(`/apps/${u.app}/log`, { ...period, search: u.userId })}
                >
                  {u.userId}
                </Link>
              </td>
              {withApp && <td>{u.app}</td>}
              <td className="num">{formatCount(u.email + u.push)}</td>
              <td className="num">{formatCount(u.email)}</td>
              <td className="num">{formatCount(u.push)}</td>
              <td className="nowrap">{formatDateTime(u.last, stats.timezone)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}
