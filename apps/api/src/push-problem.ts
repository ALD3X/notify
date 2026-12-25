import type { Problem } from './alerts/alert.js';

/** L'alerte à ouvrir quand Firebase refuse les push d'une app. */
export function pushProblem(app: string, setting: 'project' | 'apns', reason: string): Problem {
  const fix = 'Rouvrez « Configurer les push » dans les réglages de cette app.';
  return {
    app,
    key: setting === 'project' ? 'refused:push' : 'refused:apns',
    level: 'error',
    title:
      setting === 'project'
        ? 'Firebase refuse les push de cette app, aucun ne part'
        : "Des push n'arrivent plus sur iPhone ou dans le navigateur",
    detail: `Cause : ${reason}. ${fix}`,
  };
}
