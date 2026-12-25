export const mail = {
  to: 'lea@exemple.fr',
  from: 'Ma Boutique <no-reply@boutique.fr>',
  replyTo: 'aide@boutique.fr',
  subject: 'Commande 42 expédiée',
  text: 'Version texte',
  html: '<p>En route</p><img src="cid:logo">',
  headers: { 'List-Unsubscribe': '<https://notif.fr/x>' },
  logo: { type: 'image/png', data: Buffer.from('un logo').toString('base64') },
  category: 'boutique',
};
