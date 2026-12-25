import { MailError, noAnswer } from './mail-error.js';
import type { Mail } from './mail.js';
import { patience } from './patience.js';
import { parseSender } from './sender.js';

/** Remet un email à SendGrid, ou lève une MailError. */
export async function sendBySendGrid(mail: Mail): Promise<void> {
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
        ...(mail.headers && { headers: mail.headers }),
        ...((mail.logo || mail.files?.length) && {
          attachments: [
            ...(mail.logo ? [inlineLogo(mail.logo)] : []),
            ...(mail.files ?? []).map(({ name, type, data }) => ({
              content: data,
              type,
              filename: name,
              disposition: 'attachment',
            })),
          ],
        }),
        categories: [mail.category],
        ...(mail.notificationId && { custom_args: { notification_id: mail.notificationId } }),
      }),
      signal: AbortSignal.timeout(patience(mail)),
    });
  } catch (e) {
    throw noAnswer(e, 'SendGrid');
  }
  if (res.ok) return;

  const message = `SendGrid ${res.status} : ${reason(await res.text())}`;
  const busy =
    res.status >= 500 ||
    res.status === 429 ||
    // Après trop de requêtes invalides, tout le compte est bloqué quelques minutes.
    message.includes('temporarily blocked');
  throw new MailError(message, busy ? 'busy' : 'refused', {
    status: res.status,
    setting: busy ? undefined : SETTINGS[res.status],
  });
}

/** Les refus qui viennent d'un réglage du service ou de l'app. */
const SETTINGS: Record<number, 'key' | 'sender'> = { 401: 'key', 403: 'sender' };

const inlineLogo = ({ type, data }: NonNullable<Mail['logo']>) => ({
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
