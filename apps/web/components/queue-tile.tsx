import { Tile } from '@/components/kpi-tile';
import { formatCount, formatDuration, plural } from '@/lib/format';
import { formatMoment } from '@/lib/format-date';
import type { Stats } from '@/lib/types';

type Props = Pick<Stats, 'queue' | 'timezone'>;

/** Ce qui n'est pas encore parti, et depuis quand. */
export function QueueTile({ queue, timezone }: Props) {
  const waitingFor = queue.oldest
    ? (Date.now() - new Date(queue.oldest).getTime()) / 1_000
    : null;

  return (
    <Tile label="En attente en ce moment" value={formatCount(queue.waiting)}>
      {waitingFor === null
        ? 'Tout est parti'
        : `Le plus ancien attend depuis ${formatDuration(waitingFor)}`}
      {queue.retrying > 0 && `, ${formatCount(queue.retrying)} en nouvel essai`}
      {queue.next &&
        `. ${plural(queue.planned, 'message prévu', 'messages prévus')}, à partir du ${formatMoment(queue.next, timezone)}`}
    </Tile>
  );
}
