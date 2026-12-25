import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import { sendMail } from '../../dist/mail.js';
import { checkBackup, closeBackup } from '../../dist/smtp.js';
import { fakeSmtp } from '../smtp.mjs';
import { mail } from './mail-setup.mjs';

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
