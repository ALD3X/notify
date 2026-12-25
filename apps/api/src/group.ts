import type { Channel, NotificationRow } from './notify/notification.js';
import { fillMarkup } from './markup.js';
import { render } from './render.js';

/** Un des messages réunis. */
export interface Member {
  id: string;
  title: string;
  body: string;
  link: string | null;
  data: Record<string, unknown>;
}

/** La variable que connaît le titre d'un groupe. */
export const COUNT = 'nombre';

const LINES = 30; // dans un email. Au-delà, personne ne lit
const PUSH_LINES = 5;

/** Un seul message pour plusieurs, du plus ancien au plus récent. */
export function regroup(
  channel: Channel,
  template: string,
  members: Member[],
): Pick<NotificationRow, 'title' | 'body' | 'format' | 'button' | 'link'> {
  const last = members.at(-1)!;
  const title = render(template, { ...last.data, [COUNT]: members.length }).replace(/\s+/g, ' ');
  // Une page commune à tous, comme la liste des commentaires. Sinon, celle du dernier.
  const link = members.every((m) => m.link === last.link) ? last.link : null;
  const max = channel === 'email' ? LINES : PUSH_LINES;
  const shown = members.slice(-max);
  const more = members.length - shown.length;

  if (channel === 'email') {
    // Le même code que les autres emails : un titre reste du texte, quoi qu'il contienne.
    const lines = shown.map((m) =>
      fillMarkup(m.link ? '- [{{title}}]({{link}})' : '- {{title}}', { title: m.title, link: m.link }),
    );
    if (more > 0) lines.push(`- et ${more} autres`);
    return { title, body: lines.join('\n'), format: 'text', button: null, link };
  }
  const lines = shown.map((m) => m.body);
  if (more > 0) lines.push(`et ${more} autres`);
  return { title: title.slice(0, 200), body: lines.join('\n').slice(0, 1_000), format: 'html', button: null, link };
}
