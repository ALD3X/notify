/** app, événement, canal, titre, contenu, bouton */
export const templates = [
  [
    'boutique',
    'order.paid',
    'email',
    'Commande {{numero}} confirmée',
    'Bonjour {{prenom}},\n\nMerci pour votre commande **{{numero}}** de {{montant}}. Nous la préparons.',
    'Voir ma commande',
  ],
  [
    'boutique',
    'order.shipped',
    'email',
    'Commande {{numero}} expédiée',
    'Bonjour {{prenom}},\n\nVotre commande **{{numero}}** est en route. Livraison prévue sous 48 heures.',
    'Suivre mon colis',
  ],
  [
    'boutique',
    'invoice.sent',
    'email',
    'Votre facture, commande {{numero}}',
    'Bonjour {{prenom}},\n\nVoici la facture de votre commande **{{numero}}**. Une question\u00a0? Répondez simplement à cet email.',
  ],
  ['boutique', 'order.shipped', 'push', 'Colis expédié', 'La commande {{numero}} est en route.'],
  ['boutique', 'cart.reminder', 'push', 'Votre panier vous attend', '{{articles}} articles sont toujours réservés.'],
  ['boutique', 'order.paid', 'inbox', 'Commande confirmée', 'Nous préparons la commande {{numero}}.'],
  ['boutique', 'order.shipped', 'inbox', 'Colis expédié', 'La commande {{numero}} est en route.'],
  ['agenda', 'reminder', 'push', '{{titre}}', 'Dans {{minutes}} minutes'],
  [
    'agenda',
    'invitation',
    'email',
    'Invitation : {{titre}}',
    '{{organisateur}} vous invite à « {{titre}} », le {{date}}.',
  ],
  ['colocation', 'expense.added', 'push', 'Nouvelle dépense', '{{prenom}} a ajouté {{montant}}'],
  ['colocation', 'rent.due', 'email', 'Loyer de {{mois}}', 'Votre part du loyer est de **{{montant}}**.'],
];

/** Les pages de demo-app où mènent ses messages. */
export const links = [
  ['order.paid', '/commandes/{{numero}}', null],
  ['order.shipped', '/commandes/{{numero}}', null],
  ['cart.reminder', '/panier', 'Rappels de panier'],
];
