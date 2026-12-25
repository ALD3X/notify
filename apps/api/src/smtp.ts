import { createTransport, type Transporter } from 'nodemailer';
import { type Mail, MailError } from './mail.js';

let open: { url: string; transport: Transporter } | undefined;

/** Le serveur d'email de secours. null si SMTP_URL n'est pas définie. */
function transport(): Transporter | null {
  const url = process.env.SMTP_URL;
  if (!url) return null;
  if (open?.url !== url) {
    // Des connexions gardées ouvertes : après une panne, beaucoup d'emails partent à la suite.
    const options = { pool: true, connectionTimeout: 10_000, greetingTimeout: 10_000 };
    open = { url, transport: createTransport({ url, ...options, socketTimeout: 20_000 }) };
  }
  return open.transport;
}

export const hasBackup = () => Boolean(process.env.SMTP_URL);

/** Remet un email au serveur de secours, ou lève une MailError. */
export async function sendBySmtp(mail: Mail): Promise<void> {
  try {
    await transport()!.sendMail({
      from: mail.from,
      to: mail.to,
      replyTo: mail.replyTo ?? undefined,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: mail.headers,
      attachments: mail.logo
        ? [
            {
              cid: 'logo',
              filename: mail.logo.type === 'image/png' ? 'logo.png' : 'logo.jpg',
              content: Buffer.from(mail.logo.data, 'base64'),
              contentType: mail.logo.type,
              contentDisposition: 'inline',
            },
          ]
        : [],
    });
  } catch (e) {
    const { message, code, command, responseCode } = e as Error & {
      code?: string;
      command?: string;
      responseCode?: number;
    };
    const failure =
      code === 'EENVELOPE' && responseCode && responseCode >= 500
        ? 'refused' // l'adresse du destinataire, ou l'expéditeur
        : command === 'DATA' && !responseCode
          ? 'unconfirmed' // coupé après l'envoi du contenu
          : 'busy';
    // Cette erreur finit dans le journal et dans des alertes : sans adresse d'utilisateur.
    const reason = message.replace(/<?[^\s<>]+@[^\s<>]+>?/g, '(adresse)');
    throw new MailError(`Serveur de secours : ${reason}`, failure);
  }
}

/** Se connecte sans rien envoyer. Renvoie ce qui ne va pas, ou null. */
export async function checkBackup(): Promise<string | null> {
  return (
    (await transport()
      ?.verify()
      .then(() => null, (e: Error) => e.message)) ?? null
  );
}

export function closeBackup() {
  open?.transport.close();
  open = undefined;
}
