import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { Logger } from '@nestjs/common';
import { DelayedError, UnrecoverableError } from 'bullmq';
import { MailError } from '../../dist/mail-error.js';
import { pending, setup, style, styles } from './email-job.mjs';

Logger.overrideLogger(false);

let sendgrid;
beforeEach(() => {
  process.env.SENDGRID_API_KEY = 'SG.test';
  process.env.SENDGRID_API_URL = 'http://sendgrid.test';
  sendgrid = mock.method(globalThis, 'fetch', async () => new Response(null, { status: 202 }));
});
afterEach(() => {
  mock.restoreAll();
  for (const name of ['DRY_RUN', 'SENDGRID_API_KEY', 'SENDGRID_API_URL']) delete process.env[name];
});

const fromLea = { ...pending, sender: 'lea@dvgroup.fr' };
const byMicrosoft = {
  ...pending,
  provider: 'microsoft',
  senders: ['no-reply@boutique.fr'],
};

test("écrit depuis la boîte de la personne, qui recevra les réponses", async (t) => {
  t.mock.method(styles, 'get', async () => ({ ...style, replyTo: 'aide@boutique.fr' }));
  const { marks, sent, run } = setup({ row: fromLea });
  await run();
  assert.equal(sendgrid.mock.callCount(), 0);
  const [{ mailbox, from, replyTo, to }] = sent;
  assert.deepEqual(
    { mailbox, from, replyTo, to },
    { mailbox: 'lea@dvgroup.fr', from: 'lea@dvgroup.fr', replyTo: null, to: 'lea@exemple.fr' },
  );
  assert.deepEqual(marks, [['n1', 'sent', 1, 'microsoft']]);
});

test("ou depuis l'adresse de l'app, si elle passe par Microsoft", async (t) => {
  t.mock.method(styles, 'get', async () => ({ ...style, replyTo: 'aide@boutique.fr' }));
  const { sent, run } = setup({ row: byMicrosoft });
  await run();
  const [{ mailbox, from, replyTo }] = sent;
  assert.deepEqual(
    { mailbox, from, replyTo },
    { mailbox: 'no-reply@boutique.fr', from: style.from, replyTo: 'aide@boutique.fr' },
  );
});

test("une adresse fermée à l'app depuis sa demande ne sert plus", async () => {
  const { sent, run } = setup({ row: { ...fromLea, senders: [] } });
  await assert.rejects(run(), (e) => e instanceof UnrecoverableError && /n'a plus le droit/.test(e.message));
  assert.deepEqual(sent, []);
});

test("attend son tour sans perdre d'essai, puis part sans en reprendre un", async () => {
  const at = new Date(Date.now() + 4_000);
  const { job, sent, run } = setup({ row: fromLea, turn: at });
  await assert.rejects(run(), DelayedError);
  assert.deepEqual([job.until, job.data.turn, sent.length], [at.getTime(), true, 0]);
  await run();
  assert.equal(sent.length, 1);
  assert.equal(job.data.turn, undefined, 'un nouvel essai prendra un nouveau tour');
});

test("en simulation, le journal montre le chemin qu'aurait pris l'email", async () => {
  process.env.DRY_RUN = 'true';
  const { marks, sent, run } = setup({ row: fromLea });
  await run();
  assert.deepEqual([sent.length, marks], [0, [['n1', 'sent', 1, 'microsoft']]]);
});

test("une clé refusée par Microsoft alerte et sera réessayée, une boîte refusée non", async () => {
  const key = new MailError('Microsoft 365 refuse la clé', 'busy', { setting: 'key' });
  const mailbox = new MailError('Microsoft 365 ne trouve pas cette boîte', 'refused', { setting: 'sender' });
  const other = new MailError('Microsoft 365 400 : destinataire', 'refused', { status: 400 });
  for (const [row, fail, final, expected] of [
    [fromLea, key, false, [[null, 'refused:microsoft', 'critical']]],
    [fromLea, mailbox, true, [['boutique', 'refused:mailbox', 'error']]],
    [byMicrosoft, mailbox, true, [['boutique', 'refused:email', 'error']]],
    [fromLea, other, true, []],
  ]) {
    const { alerts, run } = setup({ row, fail });
    await assert.rejects(run(), (e) => e instanceof UnrecoverableError === final);
    assert.deepEqual(alerts.map((a) => [a.app, a.key, a.level]), expected);
    assert.doesNotMatch(JSON.stringify(alerts), /lea@/, 'sans nommer la personne');
  }
});

test('sans réponse de Microsoft, un seul nouvel essai', async () => {
  const fail = new MailError("Microsoft 365 n'a pas confirmé l'envoi", 'unconfirmed');
  const { job, run } = setup({ row: fromLea, fail });
  await assert.rejects(run(), (e) => !(e instanceof UnrecoverableError));
  assert.equal(job.data.unconfirmed, true);
  await assert.rejects(run(), UnrecoverableError);
});
