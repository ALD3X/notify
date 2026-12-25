import { createTransport } from 'nodemailer';
import { MailError, noAnswer, withoutAddresses } from './mail-error.js';
import type { Mail } from './mail.js';
import { patience } from './patience.js';
import type { Token } from './microsoft/token.js';
import { toMessage } from './mime.js';

export const NAME = 'Microsoft 365';

export const graph = () => process.env.MICROSOFT_GRAPH_URL || 'https://graph.microsoft.com';

/** Ce que le jeton dit du service. Microsoft peut en changer la forme : rien n'en dépend. */
export function read(token: string): Pick<Token, 'objectId' | 'everywhere'> {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as {
      oid?: string;
      roles?: string[];
    };
    return { objectId: claims.oid ?? null, everywhere: claims.roles?.includes('Mail.Send') ?? false };
  } catch {
    return { objectId: null, everywhere: false };
  }
}

export const wait = (res: Response) => Number(res.headers.get('retry-after')) || undefined;

const writer = createTransport({ streamTransport: true, buffer: true, newline: 'windows' });

/** Envoie un email depuis une boîte, où il reste dans les éléments envoyés. */
export async function sendByMicrosoft(token: string, mailbox: string, mail: Mail): Promise<void> {
  // En MIME, et non en JSON : lui seul accepte une version texte et le bouton « Se désinscrire ».
  const { message: mime } = await writer.sendMail(toMessage(mail));
  const user = encodeURIComponent(mailbox).replace('%40', '@');
  let res: Response;
  try {
    res = await fetch(`${graph()}/v1.0/users/${user}/sendMail`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
      body: (mime as Buffer).toString('base64'),
      signal: AbortSignal.timeout(patience(mail)),
    });
  } catch (e) {
    throw noAnswer(e, NAME);
  }
  if (res.ok) return;

  const { status } = res;
  const { code, message: detail } = explain(await res.text());
  const reason = `${NAME} ${status} : ${withoutAddresses(detail)}${code && ` (${code})`}`;
  if (status === 429 || status >= 500) {
    throw new MailError(reason, 'busy', { status, retryAfter: wait(res) });
  }
  const cause = REFUSED_MAILBOX[status];
  if (!cause) throw new MailError(reason, 'refused', { status });
  throw new MailError(`${cause} (${code || status})`, 'refused', { status, setting: 'sender' });
}

/** Les réponses qui concernent la boîte d'où part l'email, et non son destinataire. */
const REFUSED_MAILBOX: Record<number, string | undefined> = {
  401: `${NAME} ne laisse pas le service écrire depuis cette boîte`,
  403: `${NAME} ne laisse pas le service écrire depuis cette boîte`,
  404: `${NAME} ne trouve pas cette boîte`,
};

/** Microsoft détaille ses erreurs en JSON : { error: { code, message } }. */
function explain(body: string): { code: string; message: string } {
  try {
    const { code, message } = (JSON.parse(body) as { error: { code: string; message: string } }).error;
    return { code, message: message.replace(/\.$/, '').slice(0, 300) };
  } catch {
    return { code: '', message: body.slice(0, 300) || 'sans explication' };
  }
}
