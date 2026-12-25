import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import { sendMail } from '../../dist/mail.js';
import { checkBackup, closeBackup } from '../../dist/smtp.js';
import { fakeSmtp } from '../smtp.mjs';

const mail = {
  to: 'lea@exemple.fr',
  from: 'Ma Boutique <no-reply@boutique.fr>',
  replyTo: 'aide@boutique.fr',
  subject: 'Commande 42 expédiée',
  text: 'Version texte',
  html: '<p>En route</p><img src="cid:logo">',
  headers: { 'List-Unsubscribe': '<https://notif.fr/x>' },
  logo: { type: 'image/png', data: Buffer.from('un logo').toString('base64') },
  category: 'boutique',
};

let smtp, sendgrid;
let clock = Date.now();
before(async () => (smtp = await fakeSmtp()));
after(() => {
  closeBackup();
  smtp.close();
});
beforeEach(() => {
  smtp.mails.length = 0;
  smtp.lock(false);
  process.env.SMTP_URL = smtp.url;
  process.env.SENDGRID_API_KEY = 'SG.test';
  // Chaque test commence une heure après le précédent : la pause de SendGrid est finie.
  clock += 3_600_000;
  mock.timers.enable({ apis: ['Date'], now: clock });
  sendgrid = mock.method(globalThis, 'fetch', async () => new Response(null, { status: 202 }));
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  delete process.env.SMTP_URL;
  delete process.env.SENDGRID_API_KEY;
});
const answer = (status, body = 'détail') =>
  sendgrid.mock.mockImplementation(async () => new Response(body, { status }));

test('tant que SendGrid marche, le secours ne sert pas', async () => {
  assert.deepEqual(await sendMail(mail), { via: null, cause: null });
  assert.equal(smtp.mails.length, 0);
});

test("une panne passe tout par le secours pendant une minute, puis SendGrid est réessayé", async () => {
  answer(503);
  assert.deepEqual(await sendMail(mail), { via: 'smtp', cause: 'SendGrid 503 : détail' });
  assert.equal((await sendMail(mail)).via, 'smtp');
  assert.equal(sendgrid.mock.callCount(), 1, 'SendGrid est laissé tranquille');
  mock.timers.tick(61_000);
  answer(202, null);
  assert.equal((await sendMail(mail)).via, null);

  const [received] = smtp.mails;
  assert.match(received, /^From: Ma Boutique <no-reply@boutique\.fr>$/m);
  assert.match(received, /^Reply-To: aide@boutique\.fr$/m);
  assert.match(received, /^List-Unsubscribe: <https:\/\/notif\.fr\/x>$/m);
  assert.match(received, /^Content-ID: <logo>$/m);
  assert.match(received, /Version texte/);
  assert.match(received, /<p>En route<\/p>/);
});

test('une clé refusée ou une saturation comptent comme une panne, pas une adresse refusée', async () => {
  for (const status of [401, 429]) {
    answer(status);
    assert.equal((await sendMail(mail)).via, 'smtp', `SendGrid ${status}`);
    mock.timers.tick(61_000);
  }
  for (const status of [400, 403]) {
    answer(status);
    await assert.rejects(sendMail(mail), { failure: 'refused', status });
  }
  assert.equal(smtp.mails.length, 2);
});

test('un email peut-être parti revient à celui qui l’envoie, et son second essai passe par le secours', async () => {
  sendgrid.mock.mockImplementation(async () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
  });
  await assert.rejects(sendMail(mail), { failure: 'unconfirmed' });
  assert.equal(smtp.mails.length, 0);
  assert.equal((await sendMail(mail)).via, 'smtp');
});

test('si le secours échoue aussi, les deux causes sont données, sans adresse', async () => {
  answer(503);
  await assert.rejects(sendMail({ ...mail, to: 'inconnu@exemple.fr' }), (e) => {
    assert.equal(e.failure, 'refused');
    assert.match(e.message, /^SendGrid 503 : détail\. Serveur de secours : .*550/);
    assert.doesNotMatch(e.message, /inconnu@/);
    return true;
  });
  closeBackup();
  process.env.SMTP_URL = 'smtp://127.0.0.1:1';
  await assert.rejects(sendMail(mail), { failure: 'busy' });
  assert.match(await checkBackup(), /ECONNREFUSED/);
});

test('vérifie le secours sans rien envoyer', async () => {
  assert.equal(await checkBackup(), null);
  assert.equal(smtp.mails.length, 0);
  closeBackup();
  smtp.lock(true);
  assert.match(await checkBackup(), /535/);
  delete process.env.SMTP_URL;
  assert.equal(await checkBackup(), null, 'rien à vérifier');
});

test('sans clé SendGrid, le serveur SMTP est le seul, et ce n’est pas une panne', async () => {
  delete process.env.SENDGRID_API_KEY;
  assert.deepEqual(await sendMail(mail), { via: 'smtp', cause: null });
  assert.equal(sendgrid.mock.callCount(), 0);
});
