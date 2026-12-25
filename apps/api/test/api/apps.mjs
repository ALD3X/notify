import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { admin, db, request } from '../service.mjs';

test("crée une app, avec des erreurs lisibles quand la saisie est mauvaise", async () => {
  const sender = { senderName: 'Ma Boutique', senderEmail: 'no-reply@boutique.fr' };
  const { status, body } = await admin('POST', '/apps', { id: 'boutique', ...sender });
  assert.equal(status, 201);
  assert.match(body.key, /^ntf_[\w-]{43}$/);
  const twice = await admin('POST', '/apps', { id: 'boutique', ...sender });
  assert.equal(twice.status, 409);
  assert.equal(twice.body.message, "L'app « boutique » existe déjà.");

  const refused = await admin('POST', '/apps', { id: 'Ma Boutique', senderName: '', senderEmail: 'x' });
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.body.message.map((m) => m.split(' ').slice(0, 2).join(' ')), [
    "L'identifiant accepte",
    "L'adresse de",
  ]);

  const { body: app } = await admin('GET', '/apps/boutique');
  assert.equal(app.senderName, 'Ma Boutique');
  assert.equal(app.senderEmail, 'no-reply@boutique.fr');
  assert.equal(app.keys.length, 1);
  assert.equal(app.keys[0].hint, body.key.slice(0, 9));
  // La clé complète n'est jamais renvoyée ensuite, ni gardée en clair.
  assert.ok(!JSON.stringify(app).includes(body.key));
  const { rows } = await db.query('SELECT * FROM api_keys');
  assert.ok(!JSON.stringify(rows).includes(body.key));

  await admin('PATCH', '/apps/boutique', { senderName: '', senderEmail: 'bonjour@boutique.fr' });
  const { body: changed } = await admin('GET', '/apps/boutique');
  assert.equal(changed.senderName, '');
  assert.equal(changed.senderEmail, 'bonjour@boutique.fr');

  assert.equal((await admin('DELETE', '/apps/boutique')).status, 204);
  assert.equal((await admin('GET', '/apps/boutique')).status, 404);
  assert.equal((await admin('PATCH', '/apps/boutique', sender)).status, 404);
});

test("remplace la clé d'une app sans coupure, puis révoque l'ancienne", async () => {
  const { key: first } = (
    await admin('POST', '/apps', { id: 'cles', senderName: '', senderEmail: 'a@cles.fr' })
  ).body;
  await admin('PUT', '/apps/cles/messages/ping', { email: { title: 'a', body: 'b' } });
  const call = async (key) =>
    (
      await request('POST', '/notify', {
        key,
        body: { userId: 'x', event: 'ping', idempotencyKey: randomUUID() },
      })
    ).status;
  const before = (await admin('GET', '/apps/cles')).body.keys;
  assert.equal(before[0].lastUsedAt, null);

  const { key: second } = (await admin('POST', '/apps/cles/keys', { name: 'Serveur 2' })).body;
  assert.equal(await call(first), 202);
  assert.equal(await call(second), 202);
  const { keys: both } = (await admin('GET', '/apps/cles')).body;
  assert.deepEqual(both.map((k) => k.name), ['Première clé', 'Serveur 2']);
  assert.ok(both.every((k) => k.lastUsedAt));

  // Une clé ne peut pas être révoquée depuis une autre app.
  await admin('DELETE', `/apps/app1/keys/${both[0].id}`);
  assert.equal(await call(first), 202);
  await admin('DELETE', `/apps/cles/keys/${both[0].id}`);
  assert.equal(await call(first), 401);
  assert.equal(await call(second), 202);

  assert.equal((await admin('POST', '/apps/cles/keys', { name: ' ' })).status, 400);
  assert.equal((await admin('POST', '/apps/inconnue/keys', { name: 'x' })).status, 404);
  await admin('DELETE', '/apps/cles');
  assert.equal(await call(second), 401);
});
