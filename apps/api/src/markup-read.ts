import { VARIABLE } from './render.js';

// [texte](adresse), dans un modèle : l'adresse peut contenir des variables.
const LINK = /\[([^[\]]{1,500})\]\(((?:\{\{[^{}]*\}\}|[^()\s])+)\)/;
export const LINK_OR_VARIABLE = new RegExp(`${LINK.source}|${VARIABLE.source}`, 'gu');

export interface Writer {
  text(text: string): string;
  bold(content: string): string;
  link(content: string, href: string): string;
}

const INLINE =
  /\\([\s\S])|\[((?:\\[\s\S]|[^[\]\\]){1,1000})\]\(([^()\s]+)\)|\*\*((?:\\[\s\S]|[^*\\]|\*(?!\*))+)\*\*/g;

export function inline(source: string, to: Writer): string {
  let result = '';
  let end = 0;
  for (const match of source.matchAll(INLINE)) {
    const [all, escaped, label, href, bold] = match;
    result += to.text(source.slice(end, match.index));
    if (escaped !== undefined) result += to.text(escaped);
    else if (bold !== undefined) result += to.bold(inline(bold, to));
    else result += to.link(inline(label, to), href);
    end = match.index + all.length;
  }
  return result + to.text(source.slice(end));
}

type Block = { kind: 'title' | 'list' | 'text'; lines: string[] };

/** Une ligne vide sépare deux paragraphes. Une liste ou un titre se passent de ligne vide. */
export function read(source: string): Block[] {
  const blocks: Block[] = [];
  let open: Block | undefined;
  for (const line of source.split(/\r?\n/).map((l) => l.trim())) {
    if (!line) {
      open = undefined;
      continue;
    }
    const [, mark, rest] = /^([#-])\s+(.+)$/.exec(line) ?? [];
    const kind = mark === '#' ? 'title' : mark === '-' ? 'list' : 'text';
    if (open?.kind !== kind || kind === 'title') blocks.push((open = { kind, lines: [] }));
    open.lines.push(rest ?? line);
  }
  return blocks;
}
