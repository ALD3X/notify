import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDevice, admin, db, keys, mailsTo, request, settled } from '../service.mjs';
import { batch, pdf } from './setup.mjs';

test('un seul appel sert plusieurs personnes, et ne double rien s’il est rejoué', async () => {
  await addDevice('app1', 'b0', 'ok-b0');
  const recipients = Array.from({ length: 250 }, (_, i) => ({
    userId: `b${i}`,
    email: i === 1 ? undefined : `b${i}@exemple.fr`,
    data: { num: i },
  }));
  const call = { idempotencyKey: 'lot', data: { prénom: '<Léa>', num: 'x' }, recipients, attachments: [pdf(30)] };
  const { status, body } = await batch(call);
  assert.equal(status, 202);
  assert.equal(body.results.length, 250);
  assert.deepEqual(body.results.map((r) => r.userId), recipients.map((r) => r.userId));
  assert.equal(body.results[1].channels.find((c) => c.channel === 'email').status, 'skipped');
  await settled('b249');
  const [mail] = mailsTo('b249@exemple.fr');
  assert.equal(mail.subject, 'Colis 249');
  assert.match(mail.content[1].value, /&lt;Léa&gt;/);
  assert.equal(mail.attachments[0].content, pdf(30).content);

  const again = await batch(call);
  assert.deepEqual(again.body.results[5].channels.map((c) => c.id), body.results[5].channels.map((c) => c.id));
  assert.equal((await db.query("SELECT FROM notifications WHERE user_id ~ '^b\\d' ")).rowCount, 499);
  assert.equal(mailsTo('b249@exemple.fr').length, 1);

  for (const [wrong, expected] of [
    [{ recipients: [recipients[0], recipients[0]] }, /deux fois/],
    [{ recipients: [{ userId: 'c1', email: 'x' }] }, /adresse de recipients/],
    [{ recipients: [] }, /recipients/],
    [{ recipients: Array(1001).fill({ userId: 'c' }) }, /1 000 personnes au plus/],
  ]) {
    const refused = await batch({ idempotencyKey: 'faux', ...wrong });
    assert.equal(refused.status, 400);
    assert.match(String(refused.body.message), expected);
  }
  assert.equal((await batch({ ...call, event: 'inconnu' })).status, 422);
  const canceled = await request('DELETE', '/notify', { key: keys.app1, body: { idempotencyKey: 'lot:b3' } });
  assert.equal(canceled.status, 200);
});

test('un refus ne vaut que pour la personne qui refuse', async () => {
  await admin('PUT', '/apps/app1/messages/promo', {
    label: 'Promotions',
    email: { title: 'Promo', body: '<p>x</p>' },
  });
  await request('PUT', '/preferences', { key: keys.app1, body: { userId: 'non', event: 'promo', channel: 'email', accepted: false } });
  const { body } = await batch({
    event: 'promo',
    idempotencyKey: 'promo',
    recipients: ['non', 'oui'].map((userId) => ({ userId, email: `${userId}@exemple.fr` })),
  });
  assert.deepEqual(body.results.map((r) => r.channels[0].status), ['refused', 'queued']);
});
