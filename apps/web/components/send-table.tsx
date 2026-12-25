import { channelName, formatMoment, formatDuration, formatExact } from '@/lib/format';
import { rejectReason } from '@/lib/reasons';
import type { Send } from '@/lib/types';
import { ResendOne, SendNow } from './resend';
import { Table } from './table';

const seconds = (from: string, to: string) =>
  (new Date(to).getTime() - new Date(from).getTime()) / 1_000;

/** Où en est un envoi : l'étape la plus avancée, et de quoi la comprendre. */
function describe(s: Send, timezone: string): { label: string; badge: string; detail: string | null } {
  if (s.status === 'failed') return { label: 'Échec', badge: 'badge error', detail: s.error };
  if (s.status === 'skipped') return { label: 'Non envoyé', badge: 'badge', detail: s.error };
  if (s.status === 'refused') return { label: 'Refusé', badge: 'badge', detail: s.error };
  if (s.status === 'canceled') return { label: 'Annulé', badge: 'badge', detail: s.error };
  if (s.status === 'grouped') {
    return { label: 'Regroupé', badge: 'badge', detail: "Parti avec d'autres, dans un seul message" };
  }
  if (s.planned) {
    const why = s.sendAt
      ? "à la demande de l'app"
      : s.groupable
        ? 'avec ceux qui le suivront'
        : "à l'ouverture des envois";
    const detail = `Part le ${formatMoment(s.dueAt!, timezone)}, ${why}`;
    return { label: 'Prévu', badge: 'badge info', detail };
  }
  if (s.status === 'queued') {
    return s.error
      ? { label: 'Nouvel essai prévu', badge: 'badge warning', detail: s.error }
      : { label: 'En attente', badge: 'badge info', detail: null };
  }
  if (s.rejectedAt) {
    return { label: 'Rejeté', badge: 'badge warning', detail: rejectReason(s.rejectReason) };
  }
  if (s.channel === 'inbox') {
    const after = s.readAt && `Lu ${formatDuration(seconds(s.sentAt!, s.readAt))} après`;
    return { label: s.readAt ? 'Lu' : 'Affiché', badge: 'badge success', detail: after };
  }
  const label = s.complainedAt
    ? 'Signalé comme spam'
    : s.clickedAt
      ? 'Cliqué'
      : s.openedAt
        ? 'Ouvert'
        : s.deliveredAt
          ? 'Livré'
          : 'Envoyé';
  // Un message prévu, ou renvoyé après un échec, n'attendait que depuis cette date.
  const ready = [s.createdAt, s.dueAt, s.queuedAt].flatMap((at) => at ?? []).sort().at(-1)!;
  const steps = [
    s.sentAt &&
      `${s.queuedAt ? 'Renvoyé, parti' : 'Parti'} en ${formatDuration(seconds(ready, s.sentAt))}`,
    s.attempts > 1 && `au ${s.attempts}e essai`,
    s.groupCount && s.groupCount > 1 && `réunit ${s.groupCount} messages`,
    s.via === 'smtp' && `par le serveur de secours${s.error ? ` (${s.error})` : ''}`,
    s.via === 'microsoft' && 'par Microsoft 365',
    s.openedAt && `ouvert ${formatDuration(seconds(s.createdAt, s.openedAt))} après`,
  ];
  return {
    label,
    badge: s.complainedAt ? 'badge warning' : 'badge success',
    detail: steps.filter(Boolean).join(', '),
  };
}

interface Props {
  sends: Send[];
  timezone: string;
  label: string;
  withApp?: boolean;
  /** Les apps dont la personne peut renvoyer les échecs. */
  writable?: string[];
}

export function SendTable({ sends, timezone, label, withApp, writable = [] }: Props) {
  return (
    <Table label={label} className="dense sends">
      <thead>
        <tr>
          <th>Date</th>
          {withApp && <th>App</th>}
          <th>Événement</th>
          <th>Canal</th>
          <th>Utilisateur</th>
          <th>État</th>
          <th>Détail</th>
        </tr>
      </thead>
      <tbody>
        {sends.map((s) => {
          const { label: state, badge, detail } = describe(s, timezone);
          return (
            <tr key={s.id}>
              <td className="nowrap">{formatExact(s.createdAt, timezone)}</td>
              {withApp && <td>{s.app}</td>}
              <td>{s.event}</td>
              <td>{channelName[s.channel]}</td>
              <td>
                {s.userId}
                {s.recipient && <small>{s.recipient}</small>}
                {s.sender && <small>de&nbsp;{s.sender}</small>}
              </td>
              <td>
                <span className={badge}>{state}</span>
              </td>
              <td className="reason">
                {detail}
                {s.files && <small>{s.files.join(', ')}</small>}
                {s.resendable && writable.includes(s.app) && <ResendOne app={s.app} id={s.id} />}
                {s.planned && writable.includes(s.app) && <SendNow app={s.app} id={s.id} />}
              </td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
