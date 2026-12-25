import { convert } from 'html-to-text';
import { buttonHtml, type EmailStyle, FONT, page } from './email-page.js';
import { absoluteLink } from './link.js';
import { toHtml, toText } from './markup.js';
import { escapeHtml } from './render.js';

/** text : du texte simple, habillé aux couleurs de l'app. html : envoyé tel quel. */
export type Format = 'text' | 'html';

/** Un email dont les variables sont déjà remplies. */
export interface EmailContent {
  title: string;
  body: string;
  format: Format;
  /** Le texte du bouton, qui ouvre le lien du message. */
  button: string | null;
  link: string | null;
}

const CHOOSE = 'Se désinscrire ou choisir ses notifications';

/**
 * L'email à envoyer, et sa version sans mise en page. manage : la page où la personne peut
 * refuser ce message, s'il est facultatif.
 */
export function compose(
  content: EmailContent,
  style: EmailStyle,
  manage: string | null = null,
): { html: string; text: string } {
  const { title, body, format, button } = content;
  const choose = manage && `<a href="${escapeHtml(manage)}" style="color:inherit">${CHOOSE}</a>`;
  if (format === 'html') {
    // Seul ajout à un email en HTML : la personne doit pouvoir le refuser.
    const link = choose && `<p style="${FONT};font-size:13px;color:#5b6472">${choose}</p>`;
    const html = link ? body.replace(/<\/body>|$/i, (end) => link + end) : body;
    return { html, text: htmlToText(html) };
  }

  const complete = (href: string) => absoluteLink(href, style.siteUrl);
  const link = button && content.link && complete(content.link);
  const footer = join([toText(style.footer, complete), manage && `${CHOOSE} : ${manage}`]);
  const text = [
    toText(body, complete),
    link && `${button} : ${link}`,
    footer && `--\n${footer}`,
  ];
  return {
    text: join(text),
    html: page(title, style, {
      content: toHtml(body, complete) + (link ? buttonHtml(button, link, style.color) : ''),
      footer: [toHtml(style.footer, complete), choose && `<p style="margin:0 0 16px">${choose}</p>`]
        .filter(Boolean)
        .join('\n'),
    }),
  };
}

const join = (parts: (string | null)[]) => parts.filter(Boolean).join('\n\n');

const htmlToText = (html: string) =>
  convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'img', format: 'skip' },
      { selector: 'a', options: { hideLinkHrefIfSameAsText: true } },
    ],
  });
