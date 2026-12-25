import { formatCount, formatDecimal, formatDuration, formatShare, plural } from '@/lib/format';
import { formatMoment } from '@/lib/format-date';
import type { Stats } from '@/lib/types';
import { Delta } from '@/components/delta';
import { Tile } from '@/components/kpi-tile';
import { deliveryOf, sentOf, successOf, untrackedOf } from '@/components/rates';

export function Kpis({ totals, previous, queue, tracking, timezone }: Stats) {
  const sent = sentOf(totals);
  const failed = totals?.failed ?? 0;
  const pushes = (totals?.push ?? 0) + (totals?.skipped ?? 0);
  const settled = (totals?.delivered ?? 0) + (totals?.rejected ?? 0);
  const pending = totals ? totals.email - untrackedOf(totals) - settled : 0;
  const waitingFor = queue.oldest
    ? (Date.now() - new Date(queue.oldest).getTime()) / 1_000
    : null;

  return (
    <dl className="kpis">
      <Tile
        label="Messages envoyés"
        value={formatCount(sent)}
        delta={<Delta now={sent} before={sentOf(previous)} />}
        lead
      >
        {sent > 0 && (
          <span className="share" aria-hidden>
            <i className="key-email" style={{ flexGrow: totals!.email }} />
            <i className="key-push" style={{ flexGrow: totals!.push }} />
          </span>
        )}
        <span className="legend">
          <span className="key-email">{plural(totals?.email ?? 0, 'email', 'emails')}</span>
          <span className="key-push">{formatCount(totals?.push ?? 0)} push</span>
        </span>
      </Tile>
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
      <Tile label="En attente en ce moment" value={formatCount(queue.waiting)}>
        {waitingFor === null
          ? 'Tout est parti'
          : `Le plus ancien attend depuis ${formatDuration(waitingFor)}`}
        {queue.retrying > 0 && `, ${formatCount(queue.retrying)} en nouvel essai`}
        {queue.next &&
          `. ${plural(queue.planned, 'message prévu', 'messages prévus')}, à partir du ${formatMoment(queue.next, timezone)}`}
      </Tile>
    </dl>
  );
}
