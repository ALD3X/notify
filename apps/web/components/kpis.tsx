import { Delta } from '@/components/delta';
import { Tile } from '@/components/kpi-tile';
import { QueueTile } from '@/components/queue-tile';
import { deliveryOf, sentOf, successOf, untrackedOf } from '@/components/rates';
import { SentTile } from '@/components/sent-tile';
import { formatCount, formatDecimal, formatDuration, formatShare, plural } from '@/lib/format';
import type { Stats } from '@/lib/types';

export function Kpis({ totals, previous, queue, tracking, timezone }: Stats) {
  const sent = sentOf(totals);
  const failed = totals?.failed ?? 0;
  const pushes = (totals?.push ?? 0) + (totals?.skipped ?? 0);
  const settled = (totals?.delivered ?? 0) + (totals?.rejected ?? 0);
  const pending = totals ? totals.email - untrackedOf(totals) - settled : 0;

  return (
    <dl className="kpis">
      <SentTile totals={totals} previous={previous} />
      <Tile
        label="Taux de réussite"
        value={formatShare(sent, sent + failed)}
        delta={
          <Delta
            now={successOf(totals)}
            before={successOf(previous)}
            unit="points"
            better="up"
          />
        }
      >
        {plural(failed, 'échec', 'échecs')}
        {totals && totals.retried > 0 && (
          <>, {plural(totals.retried, 'envoi réussi', 'envois réussis')} après un nouvel essai</>
        )}
      </Tile>
      <Tile
        label="Délai d'envoi médian"
        value={formatDuration(totals?.median ?? null)}
        delta={
          <Delta now={totals?.median ?? null} before={previous?.median ?? null} better="down" />
        }
      >
        {totals?.p95 != null && <>95 % des envois en moins de {formatDuration(totals.p95)}</>}
      </Tile>
      <Tile
        label="Utilisateurs touchés"
        value={formatCount(totals?.users ?? 0)}
        delta={<Delta now={totals?.users ?? 0} before={previous?.users ?? 0} />}
      >
        {totals && totals.users > 0 && (
          <>
            {formatDecimal(sent / totals.users)}{' '}
            {sent / totals.users < 2 ? 'message' : 'messages'} par personne
          </>
        )}
      </Tile>
      {tracking ? (
        <Tile
          label="Emails livrés"
          value={formatShare(totals?.delivered ?? 0, settled)}
          delta={
            <Delta
              now={deliveryOf(totals)}
              before={deliveryOf(previous)}
              unit="points"
              better="up"
            />
          }
        >
          {plural(totals?.rejected ?? 0, 'rejeté', 'rejetés')}
          {pending > 0 && <>, {formatCount(pending)} sans nouvelles pour l&apos;instant</>}
        </Tile>
      ) : (
        <Tile label="Push sans appareil" value={formatCount(totals?.skipped ?? 0)}>
          {pushes > 0 && <>{formatShare(totals?.skipped ?? 0, pushes)} des push demandés</>}
        </Tile>
      )}
      <QueueTile queue={queue} timezone={timezone} />
    </dl>
  );
}
