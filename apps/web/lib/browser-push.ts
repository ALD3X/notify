// Le SDK range son service worker sous cette adresse.
const SCOPE = '/firebase-cloud-messaging-push-scope';

/**
 * Inscrit ce navigateur chez Firebase, le temps d'un essai, et renvoie son identifiant.
 * À appeler au clic : le navigateur demande alors l'autorisation. Les erreurs
 * s'affichent telles quelles.
 */
export async function registerBrowser(
  config: Record<string, string>,
  vapidKey: string,
): Promise<string> {
  if (!window.isSecureContext) {
    throw new Error("Un navigateur n'accepte les push qu'en https. Ouvrez le dashboard en https.");
  }
  if ('Notification' in window && (await Notification.requestPermission()) !== 'granted') {
    throw new Error(
      "Les notifications sont bloquées pour ce site. Autorisez-les dans ses réglages, à gauche de l'adresse, puis recommencez.",
    );
  }
  const { initializeApp } = await import('firebase/app');
  const sdk = await import('firebase/messaging');
  if (!(await sdk.isSupported())) {
    throw new Error(
      'Ce navigateur ne reçoit pas les push. Essayez Chrome, Edge ou Firefox, hors navigation privée.',
    );
  }
  const messaging = sdk.getMessaging(initializeApp(config, config.appId));

  // Repart de zéro : sinon, le navigateur garde l'abonnement pris avec une autre clé.
  await sdk.unregister(messaging).catch(() => {});
  const worker = await navigator.serviceWorker.getRegistration(SCOPE);
  await (await worker?.pushManager.getSubscription())?.unsubscribe();

  return new Promise((resolve, reject) => {
    sdk.onRegistered(messaging, resolve);
    sdk.register(messaging, { vapidKey }).catch((e: Error) =>
      reject(
        new Error(
          `Google n'a pas pu inscrire ce navigateur. La clé Web Push vient peut-être d'un autre projet que ${config.projectId}, ou un pare-feu bloque l'accès. Détail\u00a0: ${e.message}`,
        ),
      ),
    );
  });
}

/** Le service worker prévient la page quand un push arrive. */
export function onPushReceived(callback: () => void) {
  const listen = (event: MessageEvent) => event.data?.pushReceived && callback();
  navigator.serviceWorker?.addEventListener('message', listen);
  return () => navigator.serviceWorker?.removeEventListener('message', listen);
}
