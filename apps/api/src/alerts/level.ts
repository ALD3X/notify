/** Du moins au plus grave, comme le type alert_level de Postgres. */
export const LEVELS = ['log', 'warn', 'error', 'critical'] as const;
export type Level = (typeof LEVELS)[number];

export const levelName: Record<Level, string> = {
  log: 'Info',
  warn: 'Avertissement',
  error: 'Erreur',
  critical: 'Critique',
};
