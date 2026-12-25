import { sendBySendGrid } from './sendgrid.js';
import { hasBackup, sendBySmtp } from './smtp.js';

export interface Mail {
  to: string;
  /** « Ma Boutique <no-reply@boutique.fr> » */
  from: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  headers?: Record<string, string>;
  /** Affiché dans l'email sous l'adresse cid:logo. En base64. */
  logo?: { type: string; data: string } | null;
  /** Permet de filtrer dans SendGrid : le nom de l'app. */
  category: string;
  /** Renvoyé par le webhook de suivi de SendGrid. */
  notificationId?: string;
}

/**
 * - unreachable : la connexion n'a pas abouti, rien n'a été reçu ;
 * - unconfirmed : pas de réponse, l'email est peut-être parti ;
 * - busy : à réessayer plus tard ;
 * - refused : réessayer ne changerait rien.
 */
export type Failure = 'unreachable' | 'unconfirmed' | 'busy' | 'refused';

export class MailError extends Error {
  constructor(
    message: string,
    readonly failure: Failure,
    /** Réponse HTTP de SendGrid. */
    readonly status?: number,
  ) {
    super(message);
  }
}

export interface Sent {
  /** null : par SendGrid, comme d'habitude. */
  via: 'smtp' | null;
  /** Pourquoi SendGrid n'a pas pris cet email. */
  cause: string | null;
}

const PAUSE = 60_000;
/** SendGrid est en panne : inutile de l'essayer à chaque email. */
let outage = { until: 0, cause: '' };

/** Une panne, ou une clé refusée : les autres emails échoueraient aussi. */
const concernsAll = ({ failure, status }: MailError) => failure !== 'refused' || status === 401;

/**
 * Envoie un email par SendGrid. S'il ne marche pas et que SMTP_URL est définie, par le serveur
 * de secours, pendant une minute avant de réessayer. Lève une MailError si rien ne marche.
 */
export async function sendMail(mail: Mail): Promise<Sent> {
  if (!hasBackup()) {
    await sendBySendGrid(mail);
    return { via: null, cause: null };
  }
  // Sans clé SendGrid, le serveur SMTP est le seul : ce n'est pas une panne.
  if (!process.env.SENDGRID_API_KEY) {
    await sendBySmtp(mail);
    return { via: 'smtp', cause: null };
  }
  if (Date.now() >= outage.until) {
    try {
      await sendBySendGrid(mail);
      return { via: null, cause: null };
    } catch (e) {
      const error = e as MailError;
      if (!concernsAll(error)) throw e;
      outage = { until: Date.now() + PAUSE, cause: error.message };
      // Il est peut-être parti : à l'appelant de décider d'un second envoi.
      if (error.failure === 'unconfirmed') throw e;
    }
  }
  const { cause } = outage;
  await sendBySmtp(mail).catch((e: MailError) => {
    throw new MailError(`${cause}. ${e.message}`, e.failure);
  });
  return { via: 'smtp', cause };
}
