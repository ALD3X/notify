import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin } from '../service.mjs';

test("l'historique dit qui a fait quoi, même après la suppression", async () => {
  const sender = { senderName: 'Éphémère', senderEmail: 'a@b.fr' };
  const { body: created } = await admin('POST', '/apps', { id: 'ephemere', ...sender });
  await admin('PATCH', '/apps/ephemere', sender);
  const { body: app } = await admin('GET', '/apps/ephemere');
  await admin('DELETE', `/apps/ephemere/keys/${app.keys[0].id}`);
  await admin('DELETE', `/apps/ephemere/keys/${app.keys[0].id}`); // déjà fait : rien à noter
  await admin('DELETE', '/apps/ephemere');

  const { body } = await admin('GET', '/history?app=ephemere');
  assert.deepEqual(
    body.rows.map(({ email, action, app, target }) => ({ email, action, app, target })),
    [
      { action: 'app.delete', target: null },
      { action: 'key.revoke', target: 'Première clé' },
      { action: 'app.sender', target: 'Éphémère <a@b.fr>' },
      { action: 'app.create', target: null },
    ].map((entry) => ({ email: 'moi@exemple.fr', app: 'ephemere', ...entry })),
  );
  assert.ok(!JSON.stringify((await admin('GET', '/history')).body).includes(created.key));

  const first = (await admin('GET', '/history')).body;
  assert.equal(first.rows.length, 50);
  const second = (await admin('GET', `/history?before=${first.next}`)).body;
  assert.ok(BigInt(second.rows[0].id) < BigInt(first.rows.at(-1).id));
  const mine = (await admin('GET', '/history?email=mobile@exemple.fr')).body.rows;
  assert.deepEqual(mine.map((h) => h.action), ['account.password']);
  const roles = (await admin('GET', '/history')).body.rows.filter((h) => h.action.startsWith('role'));
  assert.ok(roles.some((h) => h.detail === 'app1 : lire'));
});
