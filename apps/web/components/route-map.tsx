import { formatCount } from '@/lib/format';
import type { Stats } from '@/lib/types';
import { Panel } from '@/components/page';
import { BAD, CHANNELS, COLUMNS, FLOW, type Node, NODE, place, sum, WIDTH } from '@/components/route-layout';
import { OUTCOMES, routes } from '@/components/routes';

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
