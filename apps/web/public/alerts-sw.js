// Affiche les alertes du dashboard, même quand il est fermé.
self.addEventListener('push', (event) => {
  const { title, body, tag, path } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag, // un nouveau message sur la même alerte remplace le précédent...
      renotify: true, // ... mais sonne quand même
      data: { path },
      icon: '/icon-192.png',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data.path));
});
