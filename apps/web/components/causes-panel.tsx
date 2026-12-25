import { Link } from '@/components/link';
import { formatCount } from '@/lib/format';
import { formatDateTime } from '@/lib/format-date';
import { type Period, withQuery } from '@/lib/period';
import { rejectReason } from '@/lib/reasons';
import type { Stats } from '@/lib/types';
import { EventCell } from '@/components/event-cell';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';

interface Props {
  stats: Stats;
  period: Period;
  withApp?: boolean;
}

export function CausesPanel({ stats, period, withApp }: Props) {
  const { causes, timezone } = stats;
  return (
    <Panel
      title="Causes des échecs et des rejets"
      description="Un échec n'est pas parti. Un rejet est parti, puis a été refusé par la messagerie du destinataire."
    >
      {causes.length === 0 ? (
        <p>Aucun échec ni rejet sur la période.</p>
      ) : (
        <Table label="Causes des échecs et des rejets" className="causes">
          <thead>
            <tr>
              <th>Cause</th>
              <th>Type</th>
              <th>Événement</th>
              <th className="num">Messages</th>
              <th className="num">Utilisateurs</th>
              <th>Dernier</th>
            </tr>
          </thead>
          <tbody>
            {causes.map((c) => (
              <tr key={`${c.app} ${c.event} ${c.channel} ${c.kind} ${c.cause}`}>
                <td className="reason">
                  <Link
                    href={withQuery(`/apps/${c.app}/log`, {
                      ...period,
                      event: c.event,
                      channel: c.channel,
                      state: c.kind,
                    })}
                  >
                    {c.kind === 'rejected' ? rejectReason(c.cause) : c.cause}
                  </Link>
                </td>
                <td>
                  <span className={c.kind === 'failed' ? 'badge error' : 'badge warning'}>
                    {c.kind === 'failed' ? 'Échec' : 'Rejet'}
                  </span>
                </td>
                <EventCell channel={c.channel} app={withApp ? c.app : undefined}>
                  {c.event}
                </EventCell>
                <td className="num">
                  {formatCount(c.count)}
                  <span className="unit"> {c.count < 2 ? 'message' : 'messages'}</span>
                </td>
                <td className="num">
                  {formatCount(c.users)}
                  <span className="unit">
                    {c.users < 2 ? ' utilisateur' : ' utilisateurs'}
                  </span>
                </td>
                <td className="nowrap">{formatDateTime(c.last, timezone)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}
