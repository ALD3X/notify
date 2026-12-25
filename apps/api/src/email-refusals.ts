import type { Problem } from './alerts/alert.js';
import type { NotificationRow } from './notify/notification.js';

// Quand un réglage est en cause, et non ce message : les suivants échoueront aussi.
export type Refusal = (n: NotificationRow, message: string, setting: 'key' | 'sender') => Problem;

export const refusedBySendGrid: Refusal = (n, message, setting) =>
  setting === 'key'
    ? {
        app: null,
        key: 'refused:email',
        level: 'critical',
        title: 'SendGrid refuse la clé du service, aucun email ne part',
        detail: `${message}. Vérifiez SENDGRID_API_KEY, et le crédit d'envois du compte SendGrid.`,
      }
    : {
        app: n.app_id,
        key: 'refused:email',
        level: 'error',
        title: "SendGrid refuse l'expéditeur, aucun email ne part",
        detail: `${message}. Vérifiez l'adresse de l'expéditeur, et que son domaine est authentifié dans SendGrid.`,
      };

export const refusedByMicrosoft: Refusal = (n, message, setting) => {
  if (setting === 'key') {
    return {
      app: null,
      key: 'refused:microsoft',
      level: 'critical',
      title: 'Les emails ne partent plus par Microsoft 365',
      detail: `${message}. Les emails qui passent par lui sont réessayés pendant 40 minutes environ : d'ici là, corrigez l'inscription dans le dashboard, page Microsoft 365.`,
    };
  }
  const check =
    "Vérifiez que c'est bien l'adresse de connexion d'un compte Microsoft 365, et que sa boîte fait partie de celles ouvertes au service.";
  return n.sender
    ? {
        app: n.app_id,
        key: 'refused:mailbox',
        level: 'error',
        title: "Microsoft 365 refuse une adresse d'envoi",
        // Sans dire laquelle : c'est souvent l'adresse d'une personne.
        detail: `${message}. ${check} Le journal dit de quelle adresse il s'agit.`,
      }
    : {
        app: n.app_id,
        key: 'refused:email',
        level: 'error',
        title: "Microsoft 365 refuse l'expéditeur, aucun email ne part",
        detail: `${message}. ${check}`,
      };
};
