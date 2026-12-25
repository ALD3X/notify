import { escapeHtml } from './escape.js';
import { type Level, levelName, LEVELS } from './level.js';

export type Kind = 'opened' | 'raised' | 'reminder' | 'resolved';

/** Une alerte à annoncer. */
export interface Notice {
  id: string;
  kind: Kind;
  /** null : le service lui-même. */
  app: string | null;
  level: Level;
  title: string;
  detail: string;
  count: number;
  openedAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
}

const MAX_LISTED = 10; // une panne générale ne fait pas un message interminable
const SERVICE = 'Service de notifications';
const where = ({ app }: Notice) => app ?? SERVICE;

const state: Record<Kind, (n: Notice) => string> = {
  opened: (n) => levelName[n.level],
  raised: (n) => `Aggravée, ${levelName[n.level].toLowerCase()}`,
  reminder: (n) => `Toujours en cours, ${levelName[n.level].toLowerCase()}`,
  resolved: () => 'Résolue',
};

function duration(from: Date, to: Date): string {
  const minutes = Math.round((to.getTime() - from.getTime()) / 60_000);
  if (minutes < 1) return "moins d'une minute";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / 1_440)} jours`;
}

/** Ce qui s'ajoute à la description : depuis quand, combien de fois, et par qui c'est fini. */
function context(n: Notice, now: Date): string {
  if (n.kind === 'resolved') {
    const end = `Terminée au bout de ${duration(n.openedAt, n.resolvedAt ?? now)}`;
    return n.resolvedBy ? `${end}, par ${n.resolvedBy}.` : `${end}.`;
  }
  const times = n.count > 1 ? `Signalée ${n.count} fois. ` : '';
  return n.kind === 'opened' ? times.trim() : `${times}En cours depuis ${duration(n.openedAt, now)}.`;
}

/** Une seule ligne par alerte, la plus récente, les plus graves d'abord. */
export function tidy(notices: Notice[]): Notice[] {
  const last = [...new Map(notices.map((n) => [n.id, n])).values()];
  const rank = (n: Notice) => (n.kind === 'resolved' ? -1 : LEVELS.indexOf(n.level));
  return last.sort((a, b) => rank(b) - rank(a));
}

/** Tout ce dont les différents formats ont besoin. */
export function describe(input: Notice[], dashboardUrl: string | null, now: Date) {
  const notices = tidy(input);
  const items = notices.slice(0, MAX_LISTED).map((n) => ({
    level: n.kind === 'resolved' ? null : n.level,
    label: `${state[n.kind](n)}, ${where(n)}`,
    title: n.title,
    text: [n.detail, context(n, now)].filter(Boolean).join('\n'),
    url: dashboardUrl && `${dashboardUrl}/alerts/${n.id}`,
  }));
  const [first] = notices;
  const apps = [...new Set(notices.map(where))];
  return {
    items,
    more: notices.length - items.length,
    subject:
      notices.length === 1
        ? `[${state[first.kind](first)}] ${where(first)} : ${first.title}`
        : `[${state[first.kind](first)}] ${notices.length} alertes : ${apps.slice(0, 3).join(', ')}${apps.length > 3 ? '…' : ''}`,
  };
}

export const lines = (text: string) => escapeHtml(text).replaceAll('\n', '<br>');
