import { convert } from 'html-to-text';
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

/** L'habillage des emails d'une app. */
export interface EmailStyle {
  /** Écrit en haut de l'email s'il n'y a pas de logo. */
  name: string;
  color: string;
  /** Du texte simple, comme le contenu. */
  footer: string;
  /** Complète les liens qui commencent par /. */
  siteUrl: string | null;
  logo: { width: number; height: number } | null;
}

/** L'adresse du logo dans un email : il voyage avec lui, en pièce jointe. */
export const LOGO = 'cid:logo';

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

const FONT = 'font-family:Arial,Helvetica,sans-serif';

/** Outlook ne connaît que les tableaux, et lit la taille des images dans leurs attributs. */
function page(title: string, style: EmailStyle, { content, footer }: Record<string, string>) {
  const name = escapeHtml(style.name);
  const header = style.logo
    ? `<img src="${LOGO}" alt="${name}" ${size(style.logo)} style="display:block;border:0">`
    : `<strong style="font-size:18px">${name}</strong>`;
  const row = (css: string, html: string) =>
    `<tr><td style="${FONT};${css}">\n${html}\n</td></tr>`;
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f5f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-top:4px solid ${style.color}">
${row('padding:24px 32px 0;color:#1f2937', header)}
${row('padding:24px 32px 16px;font-size:16px;line-height:1.5;color:#1f2937', content)}
${footer && row('padding:16px 32px 8px;border-top:1px solid #e5e7eb;font-size:13px;line-height:1.5;color:#5b6472', footer)}
</table>
</td></tr></table>
</body>
</html>`;
}

function buttonHtml(label: string, link: string, color: string) {
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 16px"><tr><td style="border-radius:6px;background:${color}">
<a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 24px;${FONT};font-size:16px;font-weight:bold;color:${readableOn(color)};text-decoration:none">${escapeHtml(label)}</a>
</td></tr></table>`;
}

/** Un logo prévu deux fois trop grand reste net sur les écrans fins. */
function size({ width, height }: { width: number; height: number }) {
  const ratio = Math.min(1, 200 / width, 60 / height);
  return `width="${Math.round(width * ratio)}" height="${Math.round(height * ratio)}"`;
}

/** Blanc ou bleu nuit : la couleur la plus lisible sur ce fond. */
export function readableOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const level = Number.parseInt(color.slice(i, i + 2), 16) / 255;
    return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Contraste avec le blanc, puis avec #17223e, dont la luminance est de 0,0167.
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.0667 ? '#ffffff' : '#17223e';
}
