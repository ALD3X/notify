import { Link } from '@/components/link';
import { formatCount, formatDuration, formatShare } from '@/lib/format';
import { formatDateTime } from '@/lib/format-date';
import { type Period, withQuery } from '@/lib/period';
import type { Stats } from '@/lib/types';
import { EventCell } from '@/components/event-cell';
import { Delta } from '@/components/delta';
import { untrackedOf } from '@/components/rates';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';

interface Props {
  stats: Stats;
  period: Period;
  /** La liste mélange plusieurs apps. */
  withApp?: boolean;
}

export function EventsPanel({ stats, period, withApp }: Props) {
  const { events, tracking, timezone } = stats;
  const opens = events.some((e) => e.opened + e.read > 0);
  const refusals = events.some((e) => e.refused > 0);
  return (
    <Panel title="Par événement" description="Le nom de l'événement ouvre ses envois.">
      {events.length === 0 ? (
        <p>Aucun message sur la période.</p>
      ) : (
        <Table label="Par événement" className="dense">
          <thead>
            <tr>
              <th>Événement</th>
              <th className="num">Envoyés</th>
              <th className="num">Évolution</th>
              <th className="num">Réussite</th>
              <th className="num">Échecs</th>
              <th className="num">Sans appareil</th>
              {refusals && <th className="num">Refusés</th>}
              <th className="num">Délai médian</th>
              {tracking && <th className="num">Livrés</th>}
              {opens && <th className="num">Ouverts</th>}
              {opens && <th className="num">Cliqués</th>}
              {tracking && <th className="num">Rejetés</th>}
              <th>Dernier</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => {
              const email = e.channel === 'email';
              const inbox = e.channel === 'inbox';
              const tracked = e.sent - untrackedOf(e);
              return (
                <tr key={`${e.app} ${e.event} ${e.channel}`}>
                  <EventCell channel={e.channel} app={withApp ? e.app : undefined}>
                    <Link
                      href={withQuery(`/apps/${e.app}/log`, {
                        ...period,
                        event: e.event,
                        channel: e.channel,
                      })}
                    >
                      {e.event}
                    </Link>
                  </EventCell>
                  <td className="num">{formatCount(e.sent)}</td>
                  <td className="num">
                    <Delta now={e.sent} before={e.previousSent} />
                  </td>
                  <td className="num">{formatShare(e.sent, e.sent + e.failed)}</td>
                  <td className="num" data-alert={e.failed > 0 || undefined}>
                    {formatCount(e.failed)}
                  </td>
                  <td className="num">{e.channel === 'push' ? formatCount(e.skipped) : '–'}</td>
                  {refusals && <td className="num">{formatCount(e.refused)}</td>}
                  <td className="num">{formatDuration(e.median)}</td>
                  {tracking && (
                    <td className="num">
                      {email ? formatShare(e.delivered, e.delivered + e.rejected) : '–'}
                    </td>
                  )}
                  {opens && (
                    <td className="num">
                      {email || inbox ? formatShare(inbox ? e.read : e.opened, tracked) : '–'}
                    </td>
                  )}
                  {opens && (
                    <td className="num">{email ? formatShare(e.clicked, tracked) : '–'}</td>
                  )}
                  {tracking && <td className="num">{email ? formatCount(e.rejected) : '–'}</td>}
                  <td className="nowrap">{formatDateTime(e.last, timezone)}</td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}
