import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { sendByMicrosoft } from '../../dist/microsoft.js';
import { requestToken } from '../../dist/microsoft/token.js';
import { CLIENT_ID, fakeMicrosoft, OBJECT_ID, SECRET, TENANT } from '../microsoft.mjs';

const registration = { tenant: TENANT, clientId: CLIENT_ID, secret: SECRET };
const mail = {
  to: 'client@exemple.fr',
  from: 'Équipe support <support@dvgroup.fr>',
  replyTo: 'aide@dvgroup.fr',
  subject: 'Votre commande n° 42 est expédiée, avec toutes nos excuses pour le retard',
  text: 'Bonjour Léa,\n\nÀ bientôt',
  html: '<p>Bonjour Léa</p><img src="cid:logo">',
  headers: { 'List-Unsubscribe': '<https://notif.fr/x>' },
  logo: { type: 'image/png', data: Buffer.from('un logo').toString('base64') },
  category: 'boutique',
};

let microsoft;
before(async () => (microsoft = await fakeMicrosoft()));
after(() => microsoft.close());
beforeEach(() => {
  process.env.MICROSOFT_LOGIN_URL = microsoft.url;
  process.env.MICROSOFT_GRAPH_URL = microsoft.url;
});
afterEach(() => {
  delete process.env.MICROSOFT_LOGIN_URL;
  delete process.env.MICROSOFT_GRAPH_URL;
  microsoft.down = false;
  microsoft.roles = undefined;
});

test('échange le secret contre un jeton, et lit ce que le service peut faire', async () => {
  const limited = await requestToken(registration);
  assert.deepEqual(
    [limited.lifetime, limited.objectId, limited.everywhere],
    [3_600, OBJECT_ID, false],
  );
  const [asked] = microsoft.tokens;
  assert.deepEqual([asked.grant, asked.scope], ['client_credentials', `${microsoft.url}/.default`]);

  microsoft.roles = ['Mail.Send', 'User.Read.All'];
  assert.equal((await requestToken(registration)).everywhere, true, 'Mail.Send donné dans Entra');
});

test('un jeton illisible ne gêne pas les envois', async (t) => {
  const { fetch } = globalThis;
  t.after(() => (globalThis.fetch = fetch));
  globalThis.fetch = async () => Response.json({ access_token: 'opaque', expires_in: 60 });
  assert.deepEqual(await requestToken(registration), {
    value: 'opaque',
    lifetime: 60,
    objectId: null,
    everywhere: false,
  });
});

test('une clé refusée dit quoi corriger, et peut être réessayée', async () => {
  for (const [change, expected] of [
    [{ tenant: 'autre.fr' }, /refuse le service : cet annuaire n'existe pas\. Vérifiez l'ID de l'annuaire$/],
    [{ clientId: 'autre' }, /l'inscription n'existe pas dans cet annuaire/],
    [{ secret: 'faux' }, /le secret est faux\. Copiez la colonne « Valeur »/],
  ]) {
    await assert.rejects(requestToken({ ...registration, ...change }), (e) => {
      assert.match(e.message, expected);
      assert.deepEqual([e.failure, e.setting], ['busy', 'key']);
      return true;
    });
  }
});

test("une panne de l'annuaire n'est pas une clé refusée", async () => {
  microsoft.down = true;
  await assert.rejects(requestToken(registration), { failure: 'busy', setting: undefined });
  process.env.MICROSOFT_LOGIN_URL = 'http://127.0.0.1:1';
  await assert.rejects(requestToken(registration), { failure: 'unreachable', setting: undefined });
});

test("écrit l'email en MIME, avec sa version texte, son logo et ses en-têtes", async () => {
  const { value } = await requestToken(registration);
  await sendByMicrosoft(value, 'support@dvgroup.fr', mail);
  const sent = microsoft.mails.at(-1);
  assert.deepEqual([sent.mailbox, sent.type], ['support@dvgroup.fr', 'text/plain']);
  assert.deepEqual(
    [sent.from, sent.to, sent.replyTo, sent.subject, sent.text, sent.html, sent.unsubscribe],
    [mail.from, mail.to, mail.replyTo, mail.subject, mail.text.replaceAll('\n', '\r\n'), mail.html, '<https://notif.fr/x>'],
  );
  assert.match(sent.raw, /^Content-ID: <logo>\r$/m);
});

test("une adresse particulière reste une seule partie de l'URL", async () => {
  const { value } = await requestToken(registration);
  for (const mailbox of ["o'brien+x@dvgroup.fr", 'a/../b@dvgroup.fr', 'léa@dvgroup.fr']) {
    await sendByMicrosoft(value, mailbox, { ...mail, from: 'x@dvgroup.fr' });
    assert.equal(microsoft.mails.at(-1).mailbox, mailbox);
  }
});

test('distingue la boîte refusée, le destinataire refusé, la saturation et le silence', async () => {
  const { value } = await requestToken(registration);
  const send = (mailbox, more) => sendByMicrosoft(value, mailbox, { ...mail, ...more });
  const mailboxRefused = { failure: 'refused', setting: 'sender' };
  await assert.rejects(send('fermee@dvgroup.fr'), {
    ...mailboxRefused,
    status: 403,
    message: 'Microsoft 365 ne laisse pas le service écrire depuis cette boîte (ErrorAccessDenied)',
  });
  await assert.rejects(send('inconnue@dvgroup.fr'), {
    ...mailboxRefused,
    status: 404,
    message: 'Microsoft 365 ne trouve pas cette boîte (ErrorInvalidUser)',
  });
  await assert.rejects(send('support@dvgroup.fr', { to: 'invalide@exemple.fr' }), (e) => {
    assert.deepEqual([e.failure, e.setting], ['refused', undefined]);
    assert.equal(
      e.message,
      'Microsoft 365 400 : At least one recipient is not valid: (adresse) (ErrorInvalidRecipients)',
    );
    return true;
  });
  await assert.rejects(send('saturee@dvgroup.fr'), { failure: 'busy', status: 429, retryAfter: 1 });
  await assert.rejects(send('coupee@dvgroup.fr'), { failure: 'unconfirmed' });
  await assert.rejects(sendByMicrosoft('faux', 'support@dvgroup.fr', mail), {
    ...mailboxRefused,
    status: 401,
  });
});
