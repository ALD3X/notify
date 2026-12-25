import { EventRow } from '@/components/event-row';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import type { Period } from '@/lib/period';
import type { Stats } from '@/lib/types';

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
            {events.map((e) => (
              <EventRow
                key={`${e.app} ${e.event} ${e.channel}`}
                event={e}
                period={period}
                timezone={timezone}
                withApp={withApp}
                show={{ tracking, opens, refusals }}
              />
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}
