import type { EmailContent } from './email.js';
import { renderLink } from './link.js';
import { fillMarkup } from './markup.js';
import type { Channel } from './notify/notification.js';
import { blanks, escapeHtml, render } from './render.js';

type Data = Record<string, unknown>;

/** Un message avec ses {{variables}}. Seul un email a un format et un bouton. */
export interface Template extends EmailContent {
  channel: Channel;
}

/** Remplit un message. Chaque valeur est protégée selon l'endroit où elle va. */
export function fill({ channel, title, body, format, button, link }: Template, data: Data) {
  return {
    title: render(title, data).replace(/\s+/g, ' '), // un objet d'email tient sur une ligne
    body:
      channel !== 'email'
        ? render(body, data)
        : format === 'text'
          ? fillMarkup(body, data)
          : render(body, data, escapeHtml),
    format,
    button: button && render(button, data),
    link: link && renderLink(link, data),
  };
}

/** Ce que l'app n'a pas donné, et qui laissera un blanc dans le message. */
export function missing(template: Template, data: Data): string[] {
  const { title, body, button, link } = template;
  const names = blanks([title, body, button, link].join(' '), data).map((name) => `« ${name} »`);
  if (link && !renderLink(link, data)) names.push('une adresse valable pour le lien');
  return names;
}
