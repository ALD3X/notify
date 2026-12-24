// Les causes de rejet de SendGrid. Une cause inconnue s'affiche telle quelle.
const reasons: Record<string, string> = {
  'Invalid Address': "L'adresse n'existe pas",
  'Mailbox Unavailable': 'Boîte pleine ou indisponible',
  Reputation: "Mauvaise réputation de l'expéditeur",
  Content: 'Contenu jugé indésirable',
  Technical: 'Problème technique chez le destinataire',
  'Frequency/Volume': "Trop d'emails envoyés d'un coup",
  Unclassified: 'Cause non précisée par SendGrid',
  'Bounced Address': 'Adresse déjà rejetée auparavant, non réessayée',
  'Unsubscribed Address': 'Destinataire désabonné',
  'Group Unsubscribe': 'Destinataire désabonné',
  'Spam Reporting Address': 'Destinataire qui avait signalé un spam',
  Invalid: 'Adresse invalide',
  Expired: 'Livraison abandonnée après trop de temps',
};

export const rejectReason = (reason: string | null) =>
  (reason && reasons[reason]) ?? reason ?? 'Cause non précisée par SendGrid';
