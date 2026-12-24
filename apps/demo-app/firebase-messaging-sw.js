// Firebase cherche ce fichier à cette adresse exacte. Il affiche chaque push reçu, même
// quand la page est ouverte ou fermée.
self.addEventListener('push', (event) => {
  const { notification } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(notification.title, { body: notification.body }),
  );
});
