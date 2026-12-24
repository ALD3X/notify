/** Même règle que render.ts dans l'API : {{nom}}, avec ou sans espaces. */
const VARIABLE = /\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu;

/** Les variables utilisées par ces textes, sans doublon, dans l'ordre. */
export const findVariables = (...texts: string[]) => [
  ...new Set(texts.flatMap((t) => [...t.matchAll(VARIABLE)].map((m) => m[1]))),
];

/** Aperçu d'un message. Une variable sans valeur reste visible telle quelle. */
export const fillVariables = (template: string, values: Record<string, string>) =>
  template.replace(VARIABLE, (placeholder, name: string) => values[name] || placeholder);

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
