import { render, VARIABLE } from './render.js';

// Ces adresses exécuteraient ce qu'elles contiennent, ou liraient l'appareil.
const UNSAFE = /^(javascript|vbscript|data|blob|file):/i;
/** Une page du site. Avec // ou /\, un navigateur partirait sur un autre site. */
const PAGE = /^\/(?![/\\])/;
const FIRST = new RegExp(`^\\s*${VARIABLE.source}`, 'u');

/** L'adresse, si un appareil peut l'ouvrir sans danger. */
function safe(link: string): string | null {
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
  return safe(render(first, data) + render(template.slice(first.length), data, encodeURIComponent));
}

/** Vrai si ce modèle peut donner une adresse. */
export const isLink = (template: string) =>
  safe(template.replace(FIRST, 'https://x').replace(VARIABLE, 'x')) !== null;
