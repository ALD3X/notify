import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { Logger } from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';
import { EmailProcessor } from '../../dist/email.processor.js';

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

/** Un job et un service en mémoire. marks garde ce qui serait écrit en base. */
function setup({ data = {}, row = pending } = {}) {
  const marks = [];
  const alerts = [];
  const job = {
    data: { id: 'n1', ...data },
    attemptsMade: 0,
    updateData: async (next) => (job.data = next),
  };
  const service = {
    loadPending: async () => row,
    mark: async (id, status, attempts) => marks.push([id, status, attempts]),
  };
  const found = async (problem) => alerts.push(problem);
  return { job, marks, alerts, run: () => new EmailProcessor(service, styles, {}, { found }).process(job) };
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
