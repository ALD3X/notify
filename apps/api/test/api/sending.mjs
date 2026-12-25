import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { addDevice, keys, mailsTo, pushes, request, send, services, settled } from '../service.mjs';

test("refuse une clé d'API inconnue et un événement sans template", async () => {
  const body = { userId: 'x', event: 'inconnu', idempotencyKey: 'x' };
  assert.equal((await request('POST', '/notify', { key: 'faux', body })).status, 401);
  assert.equal((await request('POST', '/notify', { key: keys.app1, body })).status, 422);
});

test("un appel rejoué n'envoie qu'une fois", async () => {
  await addDevice('app1', 'u1', 'ok-u1');
  const body = {
    userId: 'u1',
    email: 'u1@exemple.fr',
    idempotencyKey: 'commande42',
    data: { num: 42, prénom: '<b>Léa</b>' },
  };
  const first = await send('app1', body);
  assert.equal(first.status, 202);
  await send('app1', body);
  const result = await settled('u1');
  await send('app1', body);
  await sleep(300);

  assert.equal(result.email.status, 'sent');
  assert.equal(result.push.status, 'sent');
  assert.deepEqual(mailsTo('u1@exemple.fr'), [
    {
      to: 'u1@exemple.fr',
      url: '/v3/mail/send',
      authorization: 'Bearer test',
      personalizations: [{ to: [{ email: 'u1@exemple.fr' }] }],
      from: { email: 'no-reply@app1.fr', name: 'app1' },
      subject: 'Colis 42',
      content: [
        { type: 'text/plain', value: '<b>Léa</b>' },
        { type: 'text/html', value: '<p>&lt;b&gt;Léa&lt;/b&gt;</p>' },
      ],
      categories: ['app1'],
      custom_args: { notification_id: first.body.find((r) => r.channel === 'email').id },
    },
  ]);
  assert.equal(pushes.filter((p) => p.ids.includes('ok-u1')).length, 1);
});

test("réessaie après une panne, un blocage temporaire ou une coupure de SendGrid", async () => {
  for (const name of ['panne', 'bloque', 'coupure']) {
    await send('app1', { userId: name, email: `${name}@exemple.fr` });
  }
  for (const name of ['panne', 'bloque', 'coupure']) {
    assert.equal((await settled(name)).email.status, 'sent', name);
    assert.equal(mailsTo(`${name}@exemple.fr`).length, 2, name);
  }
});

test("sans confirmation de SendGrid, n'envoie pas plus de deux exemplaires", async () => {
  await send('app1', { userId: 'u10', email: 'coupure-fixe@exemple.fr' });
  const { email } = await settled('u10');
  assert.equal(email.status, 'failed');
  assert.match(email.error, /n'a pas confirmé l'envoi/);
  assert.equal(mailsTo('coupure-fixe@exemple.fr').length, 2);
});

test('ne renvoie pas un email parti si Postgres tombe juste après', async () => {
  const { statuses } = services;
  const mark = statuses.mark;
  statuses.mark = async function (id, status, ...rest) {
    if (status !== 'sent') return mark.call(this, id, status, ...rest);
    statuses.mark = mark;
    throw new Error('Postgres indisponible');
  };
  await send('app1', { userId: 'u11', email: 'u11@exemple.fr' });
  assert.equal((await settled('u11')).email.status, 'sent');
  assert.equal(mailsTo('u11@exemple.fr').length, 1);
});
