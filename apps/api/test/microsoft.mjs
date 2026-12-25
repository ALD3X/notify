// Un faux Microsoft 365 : l'annuaire qui donne les jetons, et Graph qui envoie les emails.
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';

export const TENANT = '11111111-aaaa-4bbb-8ccc-000000000001';
export const CLIENT_ID = '22222222-aaaa-4bbb-8ccc-000000000002';
export const OBJECT_ID = '33333333-aaaa-4bbb-8ccc-000000000003';
export const SECRET = 'bon~secret';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Les parties utiles d'un email en MIME, tel que nodemailer l'écrit. */
function read(raw) {
  const decode = (body, encoding) =>
    encoding === 'base64'
      ? Buffer.from(body, 'base64').toString()
      : Buffer.from(
          body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))),
          'latin1',
        ).toString();
  const [head] = raw.split('\r\n\r\n', 1);
  const header = (name) =>
    head
      .replace(/\r\n[ \t]+/g, ' ')
      .match(new RegExp(`^${name}: (.*)$`, 'im'))?.[1]
      .replace(/\?= =\?/g, '?==?')
      .replace(/=\?UTF-8\?([QB])\?(.*?)\?=/gi, (_, kind, value) =>
        decode(value.replaceAll('_', ' '), kind.toUpperCase() === 'B' ? 'base64' : 'quoted'),
      );
  const part = (type) => {
    const found = raw.match(
      new RegExp(`Content-Type: ${type}[^\\r]*\\r\\nContent-Transfer-Encoding: (\\S+)\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`),
    );
    return found && decode(found[2], found[1]).trim();
  };
  return {
    from: header('From'),
    to: header('To'),
    replyTo: header('Reply-To'),
    unsubscribe: header('List-Unsubscribe'),
    subject: header('Subject'),
    text: part('text/plain'),
    html: part('text/html'),
    raw,
  };
}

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
    if (tenant) {
      const form = new URLSearchParams(body);
      const refuse = (code, description) =>
        reply(code === 7000215 || code === 7000222 ? 401 : 400, {
          error: 'invalid_client',
          error_description: `AADSTS${code}: ${description} Trace ID: 0001 Correlation ID: 0002 Timestamp: x`,
          error_codes: [code],
        });
      if (tenant !== TENANT) return refuse(90002, `Tenant '${tenant}' not found.`);
      if (form.get('client_id') !== CLIENT_ID) return refuse(700016, 'Application was not found.');
      if (form.get('client_secret') !== microsoft.secret) return refuse(7000215, 'Invalid client secret provided.');
      const token = `${encode({ alg: 'none' })}.${encode({ oid: OBJECT_ID, roles: microsoft.roles, n: microsoft.tokens.length })}.x`;
      microsoft.tokens.push({ token, scope: form.get('scope'), grant: form.get('grant_type') });
      return reply(200, { token_type: 'Bearer', expires_in: microsoft.lifetime, access_token: token });
    }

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
