// Le « texte simple » des emails. Il connaît **le gras**, [un lien](https://exemple.fr), les
// listes (- un point) et les titres (# un titre). Tout le reste s'affiche tel quel.
import { renderLink } from './link.js';
import { escapeHtml, render, VARIABLE } from './render.js';

// [texte](adresse), dans un modèle : l'adresse peut contenir des variables.
const LINK = /\[([^[\]]{1,500})\]\(((?:\{\{[^{}]*\}\}|[^()\s])+)\)/;
const LINK_OR_VARIABLE = new RegExp(`${LINK.source}|${VARIABLE.source}`, 'gu');

/** Une valeur reste du texte : ni gras, ni lien, ni liste ne peut en sortir. */
const protect = (value: string) => value.replace(/[\\*[\]()#-]/g, '\\$&');

/** Remplit un modèle en texte simple. Le résultat est encore du texte simple. */
export function fillMarkup(template: string, data: Record<string, unknown>): string {
  return template.replace(LINK_OR_VARIABLE, (match, label?: string, url?: string) => {
    if (!label || !url) return render(match, data, protect);
    const text = render(label, data, protect);
    const link = renderLink(url, data)?.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
    return link ? `[${text}](${link})` : text;
  });
}

interface Writer {
  text(text: string): string;
  bold(content: string): string;
  link(content: string, href: string): string;
}

const INLINE =
  /\\([\s\S])|\[((?:\\[\s\S]|[^[\]\\]){1,1000})\]\(([^()\s]+)\)|\*\*((?:\\[\s\S]|[^*\\]|\*(?!\*))+)\*\*/g;

function inline(source: string, to: Writer): string {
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
function read(source: string): Block[] {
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

/** complete donne l'adresse entière d'un lien, ou null s'il ne peut pas s'ouvrir. */
type Complete = (href: string) => string | null;

// Beaucoup de messageries ignorent les feuilles de style : tout est écrit sur chaque élément.
export function toHtml(source: string, complete: Complete): string {
  const html: Writer = {
    text: (text) => escapeHtml(text).replace(/\n/g, '<br>\n'),
    bold: (content) => `<strong>${content}</strong>`,
    link: (content, href) => {
      const url = complete(href);
      return url ? `<a href="${escapeHtml(url)}" style="color:inherit">${content}</a>` : content;
    },
  };
  return read(source)
    .map(({ kind, lines }) => {
      if (kind === 'title') {
        return `<h2 style="margin:0 0 16px;font-size:20px;line-height:1.3">${inline(lines[0], html)}</h2>`;
      }
      if (kind === 'text') return `<p style="margin:0 0 16px">${inline(lines.join('\n'), html)}</p>`;
      const items = lines.map((line) => `<li style="margin:0 0 4px">${inline(line, html)}</li>`);
      return `<ul style="margin:0 0 16px;padding-left:24px">\n${items.join('\n')}\n</ul>`;
    })
    .join('\n');
}

/** La même chose, pour les messageries qui n'affichent pas le HTML. */
export function toText(source: string, complete: Complete): string {
  const plain: Writer = {
    text: (text) => text,
    bold: (content) => content,
    link: (content, href) => {
      const url = complete(href);
      return url && url !== content ? `${content} (${url})` : content;
    },
  };
  return read(source)
    .map(({ kind, lines }) =>
      kind === 'list'
        ? lines.map((line) => `- ${inline(line, plain)}`).join('\n')
        : inline(lines.join('\n'), plain),
    )
    .join('\n\n');
}
