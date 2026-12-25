const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const VARIABLE = /\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu;

/** Les variables d'un modèle, sans doublon, dans l'ordre. */
export const variables = (template: string): string[] => [
  ...new Set([...template.matchAll(VARIABLE)].map(([, name]) => name)),
];

/** Celles que l'app n'a pas données. Une valeur nulle ou vide est son choix. */
export const blanks = (template: string, data: Record<string, unknown>): string[] =>
  variables(template).filter((name) => !Object.hasOwn(data, name));

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => escapes[c]);

/** Remplace {{variable}}. protect s'applique aux valeurs, jamais au modèle. */
export function render(
  template: string,
  data: Record<string, unknown>,
  protect = (value: string) => value,
): string {
  return template.replace(VARIABLE, (_, name: string) =>
    protect(Object.hasOwn(data, name) ? String(data[name] ?? '') : ''),
  );
}
