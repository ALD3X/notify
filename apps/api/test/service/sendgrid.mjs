import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { base } from './state.mjs';

export const mails = []; // requêtes reçues par le faux SendGrid
/**
 * repaired : SendGrid accepte enfin l'expéditeur, pour les adresses « repare ».
 * down : il est en panne, pour tout le monde.
 */
export const fakes = { repaired: false, down: false };

// SendGrid garde la clé privée, le service reçoit la clé publique.
export const webhookKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

/** Faux SendGrid. L'adresse du destinataire décide de la réponse. */
export const sendgrid = createServer(async (req, res) => {
  const mail = JSON.parse(await text(req));
  const to = mail.personalizations[0].to[0].email;
  mails.push({ ...mail, to, url: req.url, authorization: req.headers.authorization });
  const first = mails.filter((m) => m.to === to).length === 1;
  if (fakes.down) return res.writeHead(503).end('en panne');
  const refuse = (message, field) =>
    res.writeHead(403).end(JSON.stringify({ errors: [{ message, field }] }));

  if (to.startsWith('panne') && first) return res.writeHead(503).end('indisponible');
  if (to.startsWith('bloque') && first) {
    return refuse('You are temporarily blocked from sending emails', null);
  }
  if (to.startsWith('refuse')) return refuse('Unverified sender', 'from');
  if (to.startsWith('repare') && !fakes.repaired) return refuse('Unverified sender', 'from');
  if (to.startsWith('coupure') && (first || to.includes('fixe'))) return req.socket.destroy();
  res.writeHead(202).end();
});
export const mailsTo = (to) => mails.filter((m) => m.to === to);

/** Envoie des événements comme le fait SendGrid, signés avec sa clé privée. */
export async function webhook(events, { key = webhookKeys.privateKey, alter = (body) => body } = {}) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify(events, null, 1); // la signature porte sur les octets exacts
  const res = await fetch(`${base}/webhooks/sendgrid`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Twilio-Email-Event-Webhook-Timestamp': timestamp,
      'X-Twilio-Email-Event-Webhook-Signature': sign(
        'sha256',
        Buffer.from(timestamp + body),
        key,
      ).toString('base64'),
    },
    body: alter(body),
  });
  return res.status;
}
