const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const VARIABLE = /\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu;

/** Les variables que l'app n'a pas données. Une valeur nulle ou vide est son choix. */
export const blanks = (template: string, data: Record<string, unknown>): string[] =>
  [...template.matchAll(VARIABLE)].map(([, name]) => name).filter((n) => !Object.hasOwn(data, n));

/** Remplace {{variable}}. Avec html = true, les valeurs sont échappées. */
export function render(
  template: string,
  data: Record<string, unknown>,
  html = false,
): string {
  return template.replace(VARIABLE, (_, name: string) => {
    const value = Object.hasOwn(data, name) ? String(data[name] ?? '') : '';
    return html ? value.replace(/[&<>"']/g, (c) => escapes[c]) : value;
  });
}
