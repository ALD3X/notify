import { CLIENT_ID, SECRET, TENANT } from '../microsoft-registration.mjs';

export const registration = { tenant: TENANT, clientId: CLIENT_ID, secret: SECRET };
export const mail = {
  to: 'client@exemple.fr',
  from: 'Équipe support <support@dvgroup.fr>',
  replyTo: 'aide@dvgroup.fr',
  subject: 'Votre commande n° 42 est expédiée, avec toutes nos excuses pour le retard',
  text: 'Bonjour Léa,\n\nÀ bientôt',
  html: '<p>Bonjour Léa</p><img src="cid:logo">',
  headers: { 'List-Unsubscribe': '<https://notif.fr/x>' },
  logo: { type: 'image/png', data: Buffer.from('un logo').toString('base64') },
  category: 'boutique',
};
