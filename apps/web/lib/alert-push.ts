import type { NewDevice } from './alert-device-actions';

// À part du service worker des essais Firebase : chacun a son propre abonnement.
const WORKER = '/alerts-sw.js';
const SCOPE = '/alerts-push';

/** « Chrome sur Windows », pour reconnaître l'appareil dans une liste. */
export function deviceName(userAgent: string): string {
  const find = (names: [RegExp, string][]) =>
    names.find(([pattern]) => pattern.test(userAgent))?.[1];
  // Edge et Opera se disent aussi Chrome, et Chrome se dit aussi Safari.
  const browser = find([
    [/Edg/, 'Edge'],
    [/OPR/, 'Opera'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ]);
  const system = find([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Macintosh/, 'Mac'],
    [/Linux/, 'Linux'],
  ]);
  return `${browser ?? 'Navigateur'}${system ? ` sur ${system}` : ''}`;
}

/**
 * Abonne ce navigateur aux push d'alerte. À appeler au clic : le navigateur demande alors
 * l'autorisation. Les erreurs s'affichent telles quelles.
 */
export async function subscribeToAlerts(publicKey: string): Promise<NewDevice> {
  if (!window.isSecureContext) {
    throw new Error("Un navigateur n'accepte les push qu'en https. Ouvrez le dashboard en https.");
  }
  if (!('PushManager' in window)) {
    throw new Error(
      /iPhone|iPad/.test(navigator.userAgent)
        ? "Sur iPhone et iPad, ajoutez d'abord ce dashboard à l'écran d'accueil (Partager, puis Sur l'écran d'accueil), et ouvrez-le de là."
        : 'Ce navigateur ne reçoit pas les push. Essayez Chrome, Edge, Firefox ou Safari, hors navigation privée.',
    );
  }
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error(
      "Les notifications sont bloquées pour ce site. Autorisez-les dans ses réglages, à gauche de l'adresse, puis recommencez.",
    );
  }
  const registration = await navigator.serviceWorker.register(WORKER, { scope: SCOPE });
  // Un ancien abonnement a pu être pris avec une autre clé.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  await activated(registration);
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: publicKey,
  });
  const { endpoint, keys } = subscription.toJSON();
  return {
    name: deviceName(navigator.userAgent),
    endpoint: endpoint!,
    p256dh: keys!.p256dh,
    auth: keys!.auth,
  };
}

/** Un service worker ne reçoit d'abonnement qu'une fois actif. */
function activated({ active, waiting, installing }: ServiceWorkerRegistration): Promise<void> {
  if (active) return Promise.resolve();
  const worker = (installing ?? waiting)!;
  return new Promise((resolve) => {
    worker.addEventListener('statechange', () => worker.state === 'activated' && resolve());
  });
}
