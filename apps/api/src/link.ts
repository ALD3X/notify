import { render, VARIABLE } from './render.js';

// Ces adresses exécuteraient ce qu'elles contiennent, ou liraient l'appareil.
const UNSAFE = /^(javascript|vbscript|data|blob|file):/i;
/** Une page du site. Avec // ou /\, un navigateur partirait sur un autre site. */
const PAGE = /^\/(?![/\\])/;
const FIRST = new RegExp(`^\\s*${VARIABLE.source}`, 'u');

/** L'adresse, si un appareil peut l'ouvrir sans danger. */
export function safeLink(link: string): string | null {
  // Les navigateurs ignorent ces caractères : « java\nscript: » passerait le contrôle.
  const url = link.replace(/[\s\p{Cc}]/gu, '');
  if (PAGE.test(url)) return url;
  return URL.canParse(url) && !UNSAFE.test(url) ? url : null;
}

/**
 * Remplit un lien. Une variable placée au début peut donner l'adresse entière. Ailleurs, sa
 * valeur est encodée : elle n'ajoute ni page ni paramètre. null si le résultat n'est pas une
 * adresse.
 */
export function renderLink(template: string, data: Record<string, unknown>): string | null {
  const [first = ''] = FIRST.exec(template) ?? [];
  return safeLink(render(first, data) + render(template.slice(first.length), data, encodeURIComponent));
}

/** Vrai si ce modèle peut donner une adresse. */
export const isLink = (template: string) =>
  safeLink(template.replace(FIRST, 'https://x').replace(VARIABLE, 'x')) !== null;

/** Vrai si ce lien mène à une page du site de l'app. */
export const isPage = (link: string) => PAGE.test(link);

/** L'adresse entière. Un email ne sait pas de quel site il vient : siteUrl le lui dit. */
export function absoluteLink(link: string, siteUrl: string | null): string | null {
  const url = safeLink(link);
  if (!url || !isPage(url)) return url;
  return siteUrl && new URL(url, siteUrl).href;
}
