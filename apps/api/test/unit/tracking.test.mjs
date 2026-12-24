import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, test } from 'node:test';
import { TrackingService } from '../../dist/tracking.service.js';

const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const webhookKey = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

/** Une base qui retient seulement ce qu'on lui demande d'enregistrer. */
function setup() {
  const queries = [];
  const db = { query: async (_sql, params) => queries.push(params) };
  return { queries, tracking: new TrackingService(db) };
}
afterEach(() => delete process.env.SENDGRID_WEBHOOK_KEY);

test('traduit chaque événement de SendGrid', async () => {
  for (const [event, kind, reason] of [
    [{ event: 'delivered' }, 'delivered', null],
    [{ event: 'open' }, 'opened', null],
    [{ event: 'open', sg_machine_open: true }, 'delivered', null], // Apple Mail, pas une lecture
    [{ event: 'click' }, 'clicked', null],
    [{ event: 'spamreport' }, 'complained', null],
    [{ event: 'bounce', bounce_classification: 'Reputation' }, 'rejected', 'Reputation'],
    [{ event: 'bounce' }, 'rejected', 'Unclassified'],
    [{ event: 'dropped', reason: 'Bounced Address' }, 'rejected', 'Bounced Address'],
  ]) {
    const { queries, tracking } = setup();
    await tracking.record([{ timestamp: 1_800_000_000, notification_id: id, ...event }]);
    assert.deepEqual(queries, [[[id], [kind], [new Date(1_800_000_000_000)], [reason]]]);
  }
});

test("n'écrit rien pour les emails d'un autre outil", async () => {
  const { queries, tracking } = setup();
  await tracking.record([
    { event: 'delivered', timestamp: 1 },
    { event: 'delivered', timestamp: 1, notification_id: 'pas-un-uuid' },
    { event: 'processed', timestamp: 1, notification_id: id },
  ]);
  await tracking.record([]);
  assert.deepEqual(queries, []);
});

test('ne croit que les appels signés par SendGrid', () => {
  const body = Buffer.from('[{"event":"delivered"}]');
  const signature = sign('sha256', Buffer.concat([Buffer.from('123'), body]), privateKey);
  const signed = (...args) => setup().tracking.isSigned(...args);

  assert.equal(signed(body, '123', signature.toString('base64')), false); // pas de clé : fermé
  process.env.SENDGRID_WEBHOOK_KEY = webhookKey;
  assert.equal(signed(body, '123', signature.toString('base64')), true);
  assert.equal(signed(body, '124', signature.toString('base64')), false);
  assert.equal(signed(Buffer.from('[]'), '123', signature.toString('base64')), false);
  assert.equal(signed(body, '123', ''), false);
});
