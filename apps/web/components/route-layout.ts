import type { Channel } from '@/lib/types';
import type { Link, Outcome } from '@/components/routes';

export const WIDTH = 1100;
export const NODE = 5;
/** Les trois colonnes : d'où partent les messages, par quel canal, et ce qu'ils deviennent. */
export const COLUMNS = [214, 560, 886];
export const FLOW = 210; // la hauteur de tous les messages réunis
const GAP = 28; // la place d'une étiquette entre deux nœuds

export const CHANNELS: [Channel, string][] = [
  ['email', 'Email'],
  ['push', 'Push'],
];

export const BAD: Outcome[] = ['Rejetés', 'Échecs'];

export interface Node {
  name: string;
  label: string;
  value: number;
  y: number;
  height: number;
}

export function place(names: [string, string][], valueOf: (name: string) => number, scale: number) {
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

export const sum = (links: Link[], end: 'from' | 'to', name: string) =>
  links.reduce((total, link) => total + (link[end] === name ? link.value : 0), 0);
