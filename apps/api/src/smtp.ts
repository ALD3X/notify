import { createTransport, type Transporter } from 'nodemailer';
import { MailError, withoutAddresses } from './mail-error.js';
import type { Mail } from './mail.js';
import { toMessage } from './mime.js';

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
    await transport()!.sendMail(toMessage(mail));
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
    throw new MailError(`Serveur de secours : ${withoutAddresses(message)}`, failure);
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
