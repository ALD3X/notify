// Firebase cherche ce fichier à cette adresse exacte. Il affiche chaque push reçu, même
// quand la page est ouverte ou fermée.
self.addEventListener('push', (event) => {
  const { notification, data } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: notification.body,
      data: data?.link ?? '/',
    }),
  );
});

/** Au clic, ouvre la page du message, dans l'onglet qui la montre déjà s'il y en a un. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(show(new URL(event.notification.data, self.location.origin).href));
});

async function show(url) {
  const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const tab = tabs.find((t) => t.url === url);
  return tab ? tab.focus() : self.clients.openWindow(url);
}
