import { findApp, platformName } from '@/lib/push';
import type { AppDetails } from '@/lib/types';

export type StepId = 'project' | 'devices' | 'console' | 'app';

/** Ce que l'app a déjà, étape par étape. L'API fait foi : rien n'est retenu ici. */
export function progress({ firebase }: AppDetails) {
  const web = findApp(firebase, 'web');
  const registered = firebase !== null && firebase.apps.length > 0;
  const steps = [
    { id: 'project', label: 'Projet Firebase', done: firebase !== null, detail: firebase?.project },
    {
      id: 'devices',
      label: 'Appareils',
      done: registered,
      detail: firebase?.apps.map((app) => platformName[app.platform]).join(', '),
    },
    {
      id: 'console',
      label: 'Réglages Google',
      done: registered && (!web || firebase.webPushKey !== null),
      detail: web && firebase?.webPushKey ? 'Clé Web Push ajoutée' : undefined,
    },
    { id: 'app', label: 'Votre app', done: false, detail: undefined },
  ] as const;
  // Android seul n'a rien à régler dans la console de Google.
  const needsConsole = !registered || web || findApp(firebase, 'ios');
  return steps.filter(({ id }) => id !== 'console' || needsConsole);
}
