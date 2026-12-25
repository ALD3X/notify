import { formatDuration } from '@/lib/format';
import { formatMoment } from '@/lib/format-date';
import { rejectReason } from '@/lib/reasons';
import type { Send } from '@/lib/types';

const seconds = (from: string, to: string) =>
  (new Date(to).getTime() - new Date(from).getTime()) / 1_000;

/** Où en est un envoi : l'étape la plus avancée, et de quoi la comprendre. */
export function describe(s: Send, timezone: string): { label: string; badge: string; detail: string | null } {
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
