// Un faux Microsoft 365 : l'annuaire qui donne les jetons, et Graph qui envoie les emails.
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { read } from './microsoft-mail.mjs';
import { giveToken } from './microsoft-token.mjs';
import { SECRET } from './microsoft-registration.mjs';

/**
 * Le début de l'adresse d'envoi décide de la réponse : inconnue (pas de boîte), fermee (le
 * service n'y a pas droit), saturee (une fois), coupee (pas de réponse).
 */
export async function fakeMicrosoft({ port = 0 } = {}) {
  const microsoft = {
    /** Ce qu'il accepte et ce qu'il répond. À changer pendant un test. */
    secret: SECRET,
    roles: undefined,
    lifetime: 3_600,
    down: false,
    /** Un jeton révoqué avant l'heure. */
    revoked: new Set(),
    tokens: [],
    /** Tous les appels, puis les seuls emails acceptés. */
    calls: [],
    mails: [],
    url: '',
    close: () => server.close(),
  };
  const server = createServer(async (req, res) => {
    const body = await text(req);
    const reply = (status, json, headers) =>
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(json && JSON.stringify(json));
    if (microsoft.down) return reply(503, { error: { code: 'ServiceUnavailable', message: 'En panne.' } });

    const tenant = req.url.match(/^\/([^/]+)\/oauth2\/v2\.0\/token$/)?.[1];
    if (tenant) return giveToken(microsoft, tenant, body, reply);

    const mailbox = decodeURIComponent(req.url.match(/^\/v1\.0\/users\/([^/]+)\/sendMail$/)?.[1] ?? '');
    const token = req.headers.authorization?.replace('Bearer ', '');
    const mail = { mailbox, at: Date.now(), type: req.headers['content-type'], ...read(Buffer.from(body, 'base64').toString()) };
    const first = !microsoft.calls.some((call) => call.mailbox === mailbox);
    microsoft.calls.push(mail);
    const refuse = (status, code, message, headers) => reply(status, { error: { code, message } }, headers);
    if (!microsoft.tokens.some((t) => t.token === token) || microsoft.revoked.has(token)) {
      return refuse(401, 'InvalidAuthenticationToken', 'Access token has expired.');
    }
    if (mailbox.startsWith('inconnue')) {
      return refuse(404, 'ErrorInvalidUser', `The requested user '${mailbox}' is invalid.`);
    }
    if (mailbox.startsWith('fermee')) {
      return refuse(403, 'ErrorAccessDenied', 'Access is denied. Check credentials and try again.');
    }
    if (mailbox.startsWith('saturee') && first) {
      return refuse(429, 'ApplicationThrottled', 'Application is over its MailboxConcurrency limit.', { 'Retry-After': '1' });
    }
    if (mailbox.startsWith('coupee')) return req.socket.destroy();
    if (mail.to.startsWith('invalide')) {
      return refuse(400, 'ErrorInvalidRecipients', `At least one recipient is not valid: ${mail.to}.`);
    }
    microsoft.mails.push(mail);
    reply(202);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  microsoft.url = `http://127.0.0.1:${server.address().port}`;
  return microsoft;
}
