import type { Channel, EventStats } from '@/lib/types';

 // la place d'une étiquette entre deux nœuds
const SOURCES = 6;

export const OUTCOMES = ['Livrés', 'Partis', 'Sans appareil', 'Rejetés', 'Échecs'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Ce que sont devenus les messages d'un événement. Seul un email dit s'il est arrivé. */
const fates = (e: EventStats): [Outcome, number][] =>
  e.channel === 'email'
    ? [
        ['Livrés', e.delivered],
        ['Partis', Math.max(0, e.sent - e.delivered - e.rejected)],
        ['Rejetés', e.rejected],
        ['Échecs', e.failed],
      ]
    : [
        ['Partis', e.sent],
        ['Sans appareil', e.skipped],
        ['Échecs', e.failed],
      ];

export interface Link {
  from: string;
  to: string;
  value: number;
  channel: Channel;
}

/** Additionne les liens entre deux mêmes nœuds. */
function merge(links: Link[]): Link[] {
  const merged = new Map<string, Link>();
  for (const link of links) {
    const key = `${link.from}|${link.to}|${link.channel}`;
    const known = merged.get(key);
    if (known) known.value += link.value;
    else if (link.value > 0) merged.set(key, { ...link });
  }
  return [...merged.values()];
}

/** by : ce qui distingue les départs, l'app ou l'événement. */
export function routes(events: EventStats[], by: (e: EventStats) => string) {
  const sent = events.filter((e) => e.channel !== 'inbox');
  const total = (e: EventStats) => fates(e).reduce((sum, [, count]) => sum + count, 0);
  const sizes = new Map<string, number>();
  for (const e of sent) sizes.set(by(e), (sizes.get(by(e)) ?? 0) + total(e));
  const ranked = [...sizes].filter(([, size]) => size > 0).sort((a, b) => b[1] - a[1]);
  // Au-delà, les plus petits se lisent dans le tableau, pas dans un schéma.
  const kept = ranked.length > SOURCES ? ranked.slice(0, SOURCES - 1) : ranked;
  const names = new Set(kept.map(([name]) => name));
  const sourceOf = (e: EventStats) => (names.has(by(e)) ? by(e) : 'Les autres');
  return {
    first: merge(sent.map((e) => ({ from: sourceOf(e), to: e.channel, value: total(e), channel: e.channel }))),
    second: merge(
      sent.flatMap((e) =>
        fates(e).map(([to, value]) => ({ from: e.channel, to, value, channel: e.channel })),
      ),
    ),
    sources: [...names, ...(kept.length < ranked.length ? ['Les autres'] : [])],
  };
}
