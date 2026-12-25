import type { ReactNode } from 'react';
import {
  formatCount,
  formatDecimal,
  formatDuration,
  formatMoment,
  formatShare,
  plural,
} from '@/lib/format';
import type { Stats, Totals } from '@/lib/types';

export const sentOf = (t: Totals | null) => (t ? t.email + t.push : 0);

/** Part des messages partis parmi ceux qui ont abouti ou échoué. */
const successOf = (t: Totals | null) => {
  const sent = sentOf(t);
  const tried = sent + (t?.failed ?? 0);
  return tried ? sent / tried : null;
};
/** Les emails partis sans SendGrid : aucune nouvelle ne viendra. */
export const untrackedOf = (t: Pick<Totals, 'microsoft' | 'backup'>) => t.microsoft + t.backup;

/** Part des emails livrés parmi ceux dont SendGrid a donné des nouvelles. */
const deliveryOf = (t: Totals | null) =>
  t && t.delivered + t.rejected ? t.delivered / (t.delivered + t.rejected) : null;

interface DeltaProps {
  now: number | null;
  before: number | null;
  /** 'points' compare deux pourcentages : 97 % puis 98 % donnent +1 pt. */
  unit?: 'percent' | 'points';
  /** Sens d'une bonne nouvelle. Sans lui, l'évolution reste neutre. */
  better?: 'up' | 'down';
}

/** L'évolution depuis la période précédente. Rien s'il n'y a pas de quoi comparer. */
export function Delta({ now, before, unit = 'percent', better }: DeltaProps) {
  if (now === null || before === null || (unit === 'percent' && !before)) return null;
  const change = unit === 'points' ? (now - before) * 100 : (now / before - 1) * 100;
  const rounded = Math.abs(change) >= 10 ? Math.round(change) : Math.round(change * 10) / 10;
  const good = rounded > 0 === (better === 'up');
  const tone = !better || rounded === 0 ? undefined : good ? 'good' : 'bad';
  return (
    <span className="delta" data-tone={tone}>
      {rounded > 0 ? '+' : rounded < 0 ? '−' : '='}
      {rounded !== 0 && formatDecimal(Math.abs(rounded))}
      {rounded !== 0 && (unit === 'points' ? '\u00a0pt' : '\u00a0%')}
    </span>
  );
}

interface TileProps {
  label: string;
  value: ReactNode;
  delta?: ReactNode;
  /** Le premier chiffre, celui qu'on vient chercher. */
  lead?: boolean;
  children?: ReactNode;
}

function Tile({ label, value, delta, lead, children }: TileProps) {
  return (
    <div className={lead ? 'lead' : undefined}>
      <dt>{label}</dt>
      <dd>
        <span className="value">
          {value} {delta}
        </span>
        <small>{children}</small>
      </dd>
    </div>
  );
}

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

export function Legend({ failures }: { failures?: string }) {
  return (
    <p className="legend">
      <span className="key-email">Email</span>
      <span className="key-push">Push</span>
      {failures && <span className="key-mark">{failures}</span>}
    </p>
  );
}

export function PushStatus({ project }: { project: string | null }) {
  return project ? (
    <>Push&nbsp;: projet {project}</>
  ) : (
    <span className="badge">Push non configuré</span>
  );
}
