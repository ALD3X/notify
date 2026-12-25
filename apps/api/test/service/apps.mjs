import { keys } from './calls.mjs';
import { saveKeyFile } from './firebase.mjs';
import { admin } from './people.mjs';

/** app1 et app2, avec un message et une clé Firebase. */
export async function createApps() {
  for (const id of ['app1', 'app2']) {
    const { body } = await admin('POST', '/apps', {
      id,
      senderName: id,
      senderEmail: `no-reply@${id}.fr`,
    });
    keys[id] = body.key;
    // Les tests tournent à n'importe quelle heure.
    await admin('PUT', `/apps/${id}/hours`, { from: null, to: null });
    await admin('PUT', `/apps/${id}/messages/order.shipped`, {
      email: { title: 'Colis {{num}}', body: '<p>{{prénom}}</p>' },
      push: { title: 'Colis {{num}}', body: 'En route' },
    });
    saveKeyFile(id, `${id}-prod`);
  }
}
