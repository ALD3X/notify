// Reçoit le push d'essai de l'assistant. Firebase cherche ce fichier à cette adresse exacte.
self.addEventListener('push', (event) => {
  const { title, body } = event.data.json().notification;
  event.waitUntil(
    Promise.all([self.registration.showNotification(title, { body }), tellPages()]),
  );
});

/** L'assistant sait ainsi que le push est arrivé, même si l'ordinateur ne l'affiche pas. */
async function tellPages() {
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const page of pages) page.postMessage({ pushReceived: true });
}
