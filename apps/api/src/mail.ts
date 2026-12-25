import type { Attachment } from './files.js';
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
  files?: Attachment[];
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

interface Details {
  /** Réponse HTTP de SendGrid ou de Microsoft. */
  status?: number;
  /** Le réglage en cause, et non cet email : la clé du service, ou l'adresse d'envoi. */
  setting?: 'key' | 'sender';
  /** Secondes à attendre avant de réessayer, si c'est imposé. */
  retryAfter?: number;
}

export class MailError extends Error {
  readonly status?: number;
  readonly setting?: Details['setting'];
  readonly retryAfter?: number;

  constructor(
    message: string,
    readonly failure: Failure,
    { status, setting, retryAfter }: Details = {},
  ) {
    super(message);
    this.status = status;
    this.setting = setting;
    this.retryAfter = retryAfter;
  }
}

/** Une erreur finit dans le journal et dans des alertes : sans adresse d'utilisateur. */
export const withoutAddresses = (text: string) =>
  text.replace(/<?[^\s<>]+@[^\s<>]+>?/g, '(adresse)');

/** Rien n'a été envoyé : la connexion elle-même a échoué. */
const NOT_CONNECTED = new Set([
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** Pourquoi un fetch n'a pas eu de réponse : ECONNRESET, TimeoutError... */
export function networkCode(e: unknown): string {
  const { name, cause } = e as Error & { cause?: { code?: string } };
  return cause?.code ?? name;
}

/** Un envoi resté sans réponse. L'email est peut-être parti. */
export function noAnswer(e: unknown, service: string): MailError {
  const code = networkCode(e);
  return NOT_CONNECTED.has(code)
    ? new MailError(`${service} est injoignable (${code})`, 'unreachable')
    : new MailError(`${service} n'a pas confirmé l'envoi (${code})`, 'unconfirmed');
}

export interface Sent {
  /** smtp : par le serveur de secours. microsoft : par Microsoft 365. null : par SendGrid. */
  via: 'smtp' | 'microsoft' | null;
  /** Pourquoi SendGrid n'a pas pris cet email. */
  cause: string | null;
}

/** Le temps laissé à un envoi : un gros fichier met plus longtemps à partir. */
export const patience = (mail: Mail) => (mail.files?.length ? 60_000 : 15_000);

const PAUSE = 60_000;
/** SendGrid est en panne : inutile de l'essayer à chaque email. */
let outage = { until: 0, cause: '' };

/** Une panne, ou une clé refusée : les autres emails échoueraient aussi. */
const concernsAll = ({ failure, setting }: MailError) => failure !== 'refused' || setting === 'key';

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
