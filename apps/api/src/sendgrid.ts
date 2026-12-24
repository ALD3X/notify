import { parseSender } from './sender.js';

export interface Mail {
  to: string;
  /** « Ma Boutique <no-reply@boutique.fr> » */
  from: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  /** Les messageries y prennent leur bouton « Se désinscrire ». */
  unsubscribe?: string | null;
  /** Affiché dans l'email sous l'adresse cid:logo. */
  logo?: { type: string; data: string } | null;
  /** Permet de filtrer dans SendGrid : le nom de l'app. */
  category: string;
  /** Renvoyé par le webhook de suivi. */
  notificationId?: string;
}

/**
 * - unreachable : la connexion n'a pas abouti, SendGrid n'a rien reçu ;
 * - unconfirmed : pas de réponse, l'email est peut-être parti ;
 * - busy : à réessayer plus tard ;
 * - refused : réessayer ne changerait rien.
 */
type Failure = 'unreachable' | 'unconfirmed' | 'busy' | 'refused';

export class SendGridError extends Error {
  constructor(
    message: string,
    readonly failure: Failure,
    readonly status?: number,
  ) {
    super(message);
  }
}

const NOT_CONNECTED = new Set([
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** Remet un email à SendGrid, ou lève une SendGridError. */
export async function sendMail(mail: Mail): Promise<void> {
  const api = process.env.SENDGRID_API_URL || 'https://api.sendgrid.com';
  let res: Response;
  try {
    res = await fetch(`${api}/v3/mail/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: mail.to }] }],
        from: parseSender(mail.from),
        subject: mail.subject,
        // SendGrid refuse un contenu vide, et veut le texte en premier.
        content: [
          { type: 'text/plain', value: mail.text || mail.subject },
          { type: 'text/html', value: mail.html },
        ],
        ...(mail.replyTo && { reply_to: { email: mail.replyTo } }),
        ...(mail.unsubscribe && {
          headers: {
            'List-Unsubscribe': `<${mail.unsubscribe}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }),
        ...(mail.logo && { attachments: [attachment(mail.logo)] }),
        categories: [mail.category],
        ...(mail.notificationId && { custom_args: { notification_id: mail.notificationId } }),
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    const { name, cause } = e as Error & { cause?: { code?: string } };
    const code = cause?.code ?? name;
    throw NOT_CONNECTED.has(code)
      ? new SendGridError(`SendGrid est injoignable (${code})`, 'unreachable')
      : new SendGridError(`SendGrid n'a pas confirmé l'envoi (${code})`, 'unconfirmed');
  }
  if (res.ok) return;

  const message = `SendGrid ${res.status} : ${reason(await res.text())}`;
  const busy =
    res.status >= 500 ||
    res.status === 429 ||
    // Après trop de requêtes invalides, tout le compte est bloqué quelques minutes.
    message.includes('temporarily blocked');
  throw new SendGridError(message, busy ? 'busy' : 'refused', res.status);
}

const attachment = ({ type, data }: NonNullable<Mail['logo']>) => ({
  content: data,
  type,
  filename: type === 'image/png' ? 'logo.png' : 'logo.jpg',
  disposition: 'inline',
  content_id: 'logo',
});

/** SendGrid détaille ses erreurs en JSON : { errors: [{ message, field }] }. */
function reason(body: string): string {
  try {
    const { errors } = JSON.parse(body) as {
      errors: { message: string; field?: string | null }[];
    };
    return errors
      .map((e) => (e.field ? `${e.message} (${e.field})` : e.message))
      .join(', ');
  } catch {
    return body.slice(0, 300);
  }
}
