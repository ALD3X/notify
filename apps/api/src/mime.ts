import type { SendMailOptions } from 'nodemailer';
import type { Mail } from './mail.js';

/** Un email tel que nodemailer l'attend, pour l'envoyer ou pour l'écrire en MIME. */
export const toMessage = (mail: Mail): SendMailOptions => ({
  from: mail.from,
  to: mail.to,
  replyTo: mail.replyTo ?? undefined,
  subject: mail.subject,
  text: mail.text,
  html: mail.html,
  headers: mail.headers,
  attachments: [
    ...(mail.logo
      ? [
          {
            cid: 'logo',
            filename: mail.logo.type === 'image/png' ? 'logo.png' : 'logo.jpg',
            content: Buffer.from(mail.logo.data, 'base64'),
            contentType: mail.logo.type,
            contentDisposition: 'inline' as const,
          },
        ]
      : []),
    ...(mail.files ?? []).map(({ name, type, data }) => ({
      filename: name,
      content: Buffer.from(data, 'base64'),
      contentType: type,
    })),
  ],
});
