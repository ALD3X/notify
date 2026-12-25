/** Même règle que render.ts dans l'API : {{nom}}, avec ou sans espaces. */
const VARIABLE = /\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu;

/** Les variables utilisées par ces textes, sans doublon, dans l'ordre. */
export const findVariables = (...texts: string[]) => [
  ...new Set(texts.flatMap((t) => [...t.matchAll(VARIABLE)].map((m) => m[1]))),
];
