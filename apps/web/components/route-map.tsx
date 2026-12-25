import { formatCount } from '@/lib/format';
import type { Channel, EventStats, Stats } from '@/lib/types';
import { Panel } from './page';

const WIDTH = 1100;
const NODE = 5;
/** Les trois colonnes : d'où partent les messages, par quel canal, et ce qu'ils deviennent. */
const COLUMNS = [214, 560, 886];
const FLOW = 210; // la hauteur de tous les messages réunis
const GAP = 28; // la place d'une étiquette entre deux nœuds
const SOURCES = 6;

const CHANNELS: [Channel, string][] = [
  ['email', 'Email'],
  ['push', 'Push'],
];
const OUTCOMES = ['Livrés', 'Partis', 'Sans appareil', 'Rejetés', 'Échecs'] as const;
type Outcome = (typeof OUTCOMES)[number];
const BAD: Outcome[] = ['Rejetés', 'Échecs'];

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

interface Link {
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

interface Node {
  name: string;
  label: string;
  value: number;
  y: number;
  height: number;
}

function place(names: [string, string][], valueOf: (name: string) => number, scale: number) {
  let y = 0;
  const nodes = names.flatMap(([name, label]): Node[] => {
    const value = valueOf(name);
    if (!value) return [];
    const height = Math.max(3, value * scale);
    const node = { name, label, value, y, height };
    y += height + GAP;
    return [node];
  });
  return { nodes, height: y - GAP };
}

const sum = (links: Link[], end: 'from' | 'to', name: string) =>
  links.reduce((total, link) => total + (link[end] === name ? link.value : 0), 0);

interface Props {
  events: Stats['events'];
  /** Sur la page d'une app, ce sont ses événements qui partent. */
  app?: string;
}

/** Le trajet des messages : d'où ils partent, par où ils passent, ce qu'ils deviennent. */
export function RouteMap({ events, app }: Props) {
  const { first, second, sources } = routes(events, (e) => (app ? e.event : e.app));
  const total = first.reduce((all, { value }) => all + value, 0);
  if (!total) return null;
  const scale = FLOW / total;
  const columns = [
    place(sources.map((name) => [name, name]), (name) => sum(first, 'from', name), scale),
    place(CHANNELS, (name) => sum(second, 'from', name), scale),
    place(OUTCOMES.map((name) => [name, name]), (name) => sum(second, 'to', name), scale),
  ];
  const height = Math.max(...columns.map((column) => column.height)) + 20;
  // Chaque colonne est centrée : les rubans vont ainsi au plus droit.
  for (const column of columns) {
    const shift = (height - column.height) / 2;
    for (const node of column.nodes) node.y += shift;
  }

  const ribbons = [first, second].flatMap((links, i) => {
    const [left, right] = [columns[i], columns[i + 1]];
    const used = new Map<string, number>();
    const take = (side: string, node: Node, size: number) => {
      const y = node.y + (used.get(side + node.name) ?? 0);
      used.set(side + node.name, y - node.y + size);
      return y;
    };
    const order = (nodes: Node[], name: string) => nodes.findIndex((node) => node.name === name);
    return links
      .toSorted(
        (a, b) =>
          order(left.nodes, a.from) - order(left.nodes, b.from) ||
          order(right.nodes, a.to) - order(right.nodes, b.to),
      )
      .map((link) => {
        const size = Math.max(1.5, link.value * scale);
        const from = left.nodes.find(({ name }) => name === link.from)!;
        const to = right.nodes.find(({ name }) => name === link.to)!;
        const [x0, x1] = [COLUMNS[i] + NODE, COLUMNS[i + 1]];
        const [y0, y1] = [take('>', from, size), take('<', to, size)];
        const mid = (x0 + x1) / 2;
        const bad = (BAD as string[]).includes(link.to);
        return (
          <path
            key={`${i} ${link.from} ${link.to} ${link.channel}`}
            className={bad ? 'failed' : link.channel}
            d={`M${x0},${y0} C${mid},${y0} ${mid},${y1} ${x1},${y1} V${y1 + size} C${mid},${y1 + size} ${mid},${y0 + size} ${x0},${y0 + size} Z`}
          >
            <title>{`${from.label} vers ${to.label} : ${formatCount(link.value)}`}</title>
          </path>
        );
      });
  });

  const outcomes = columns[2].nodes.map((n) => `${n.label} ${formatCount(n.value)}`).join(', ');
  return (
    <Panel
      title="Le trajet des messages"
      description="Les emails et les push. Plus un ruban est large, plus il y a de messages."
    >
      <div className="route scroll" tabIndex={0} role="group" aria-label="Schéma du trajet des messages">
        <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={`${formatCount(total)} messages. ${outcomes}.`}>
          {ribbons}
          {columns.map(({ nodes }, i) =>
            nodes.map((node) => {
              const x = COLUMNS[i];
              const middle = node.y + node.height / 2;
              const alert = (BAD as string[]).includes(node.name);
              return (
                <g key={`${i} ${node.name}`} data-alert={alert || undefined}>
                  <rect x={x} y={node.y} width={NODE} height={node.height} rx={1.5} />
                  <text
                    x={i === 0 ? x - 12 : x + NODE + 12}
                    y={middle}
                    textAnchor={i === 0 ? 'end' : 'start'}
                    dominantBaseline="central"
                  >
                    {node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label}
                    <tspan dx={8}>{formatCount(node.value)}</tspan>
                  </text>
                </g>
              );
            }),
          )}
        </svg>
      </div>
    </Panel>
  );
}
