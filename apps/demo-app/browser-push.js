/** De vrais push : le navigateur s'inscrit chez Firebase, comme le ferait un téléphone. */
export async function register({ firebase, vapidKey }) {
  if (globalThis.Notification?.permission === 'denied') {
    throw new Error("Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur, à gauche de l'adresse.");
  }
  const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
  const { initializeApp } = await import(`${SDK}/firebase-app.js`);
  const sdk = await import(`${SDK}/firebase-messaging.js`);
  if (!(await sdk.isSupported())) {
    throw new Error('Ce navigateur ne reçoit pas les push. Essayez Chrome ou Firefox, hors navigation privée.');
  }
  const messaging = sdk.getMessaging(initializeApp(firebase, firebase.appId));

  // Repart de zéro : le projet Firebase a pu changer depuis la dernière inscription.
  await sdk.unregister(messaging).catch(() => {});
  const worker = await navigator.serviceWorker.getRegistration('/firebase-cloud-messaging-push-scope');
  await (await worker?.pushManager.getSubscription())?.unsubscribe();

  return new Promise((resolve, reject) => {
    sdk.onRegistered(messaging, resolve); // reçoit le Firebase Installation ID
    sdk.register(messaging, { vapidKey }).catch(reject);
  });
}
