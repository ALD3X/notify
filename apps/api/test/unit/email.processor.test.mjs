import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { Logger } from '@nestjs/common';
import { DelayedError, UnrecoverableError } from 'bullmq';
import { EmailProcessor } from '../../dist/email.processor.js';
import { EmailSender } from '../../dist/email.sender.js';
import { MailError } from '../../dist/mail-error.js';

Logger.overrideLogger(false);

const pending = {
  id: 'n1',
  app_id: 'boutique',
  recipient: 'lea@exemple.fr',
  title: 'Commande 42',
  body: '<p>Merci</p>',
  format: 'html',
  button: null,
  link: null,
  sender: null,
  provider: 'sendgrid',
  senders: ['support@boutique.fr', '@dvgroup.fr'],
};

const style = {
  from: 'Ma Boutique <no-reply@boutique.fr>',
  name: 'Ma Boutique',
  color: '#17223e',
  footer: '',
  siteUrl: 'https://boutique.fr',
  replyTo: null,
  logo: null,
};
const styles = { get: async () => style };

/**
 * Un job et un service en mémoire. marks garde ce qui serait écrit en base, sent ce que Microsoft
 * recevrait. turn : quand vient le tour de l'email dans sa boîte. fail : l'erreur de Microsoft.
 */
function setup({ data = {}, row = pending, turn = null, fail } = {}) {
  const marks = [];
  const alerts = [];
  const sent = [];
  const job = {
    data: { id: 'n1', ...data },
    attemptsMade: 0,
    updateData: async (next) => (job.data = next),
    moveToDelayed: async (at) => (job.until = at),
  };
  const service = {
    loadPending: async () => row,
    mark: async (id, status, attempts, error, via) =>
      marks.push([id, status, attempts, ...(via ? [via] : [])]),
  };
  const microsoft = {
    turn: async () => turn,
    send: async (mailbox, mail) => {
      if (fail) throw fail;
      sent.push({ mailbox, ...mail });
    },
  };
  const found = async (problem) => alerts.push(problem);
  const sender = new EmailSender(styles, {}, { found }, microsoft, microsoft, null);
  const run = () => new EmailProcessor(service, service, sender).process(job);
  return { job, marks, alerts, sent, run };
}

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

test('envoie par SendGrid, puis note le message comme parti', async () => {
  const { marks, run } = setup();
  await run();
  const [url, { headers, body }] = sendgrid.mock.calls[0].arguments;
  assert.equal(url, 'http://sendgrid.test/v3/mail/send');
  assert.equal(headers.Authorization, 'Bearer SG.test');
  assert.deepEqual(JSON.parse(body).from, { email: 'no-reply@boutique.fr', name: 'Ma Boutique' });
  assert.deepEqual(marks, [['n1', 'sent', 1]]);
});

test("avec DRY_RUN, rien n'est envoyé", async () => {
  process.env.DRY_RUN = 'true';
  const { marks, run } = setup();
  await run();
  assert.equal(sendgrid.mock.callCount(), 0);
  assert.deepEqual(marks, [['n1', 'sent', 1]]);
});

test("n'envoie pas deux fois un message déjà traité ou déjà accepté", async () => {
  const done = setup({ row: null });
  await done.run();
  const accepted = setup({ data: { accepted: true } });
  await accepted.run();
  assert.equal(sendgrid.mock.callCount(), 0);
  assert.deepEqual([done.marks.length, accepted.marks.length], [0, 1]);
});

test('réessaie quand SendGrid sature ou tombe, pas quand il refuse', async () => {
  const errors = JSON.stringify({ errors: [{ message: 'Bad address', field: 'to' }] });
  for (const [status, body, final] of [
    [429, 'Too many requests', false],
    [503, '<html>indisponible</html>', false],
    [400, errors, true],
    [401, errors, true],
  ]) {
    sendgrid.mock.mockImplementation(async () => new Response(body, { status }));
    const { marks, run } = setup();
    await assert.rejects(run(), (e) => {
      assert.equal(e instanceof UnrecoverableError, final, `SendGrid ${status}`);
      return e.message.startsWith(`SendGrid ${status} : `);
    });
    assert.deepEqual(marks, []);
  }
});

test('sans réponse de SendGrid, un seul nouvel essai', async () => {
  const cut = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
  sendgrid.mock.mockImplementation(async () => {
    throw cut;
  });
  const { job, run } = setup();
  await assert.rejects(run(), (e) => !(e instanceof UnrecoverableError));
  assert.equal(job.data.unconfirmed, true);
  await assert.rejects(run(), UnrecoverableError);
});

test("une clé ou un expéditeur refusé alerte, une adresse invalide non", async () => {
  for (const [status, expected] of [
    [401, [{ app: null, key: 'refused:email', level: 'critical' }]],
    [403, [{ app: 'boutique', key: 'refused:email', level: 'error' }]],
    [400, []],
    [503, []],
  ]) {
    sendgrid.mock.mockImplementation(async () => new Response('détail', { status }));
    const { alerts, run } = setup();
    await assert.rejects(run());
    assert.deepEqual(
      alerts.map(({ app, key, level }) => ({ app, key, level })),
      expected,
      `SendGrid ${status}`,
    );
  }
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
