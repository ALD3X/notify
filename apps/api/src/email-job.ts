import type { Sent } from './mail.js';
import type { NotificationRow } from './notify/notification.js';

export interface EmailJob {
  id: string;
  /** L'email est parti, il ne reste qu'à l'enregistrer. */
  accepted?: Sent;
  /** Un essai est resté sans réponse : l'email est peut-être parti. */
  unconfirmed?: boolean;
  /** Il a attendu son tour dans sa boîte Microsoft : c'est à lui. */
  turn?: boolean;
}

/** Il part d'une boîte Microsoft 365 : celle que l'app a choisie, ou la sienne. */
export const byMicrosoft = (n: NotificationRow) => n.sender !== null || n.provider === 'microsoft';

/** Les messageries y prennent leur bouton « Se désinscrire ». */
export const unsubscribe = (page: string) => ({
  'List-Unsubscribe': `<${page}/unsubscribe>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
});
