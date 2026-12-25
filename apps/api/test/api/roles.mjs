import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, joinAs, on, role, statuses } from '../service.mjs';

test('un droit retiré cesse aussitôt, et les rôles se corrigent', async () => {
  const id = await role('Temporaire', [on('app1', 'read')]);
  const call = await joinAs('stagiaire@exemple.fr', id);
  assert.equal((await call('GET', '/apps/app1')).status, 200);

  const update = (name, permissions) =>
    admin('PUT', `/roles/${id}`, { name, admin: false, permissions });
  // Une app en double ou inconnue ne gêne pas : les droits se cumulent, l'inconnue est ignorée.
  const messy = [on('app2', 'read'), on('app2', 'write'), on('disparue', 'read'), on('app1')];
  assert.equal((await update(' Temporaire bis ', messy)).status, 204);
  const { body: roles } = await admin('GET', '/roles');
  assert.deepEqual(roles.find((r) => r.id === id), {
    id,
    name: 'Temporaire bis',
    admin: false,
    permissions: [on('app2', 'read', 'write')],
    users: ['stagiaire@exemple.fr'],
  });
  assert.deepEqual(await statuses(call('GET', '/apps/app1'), call('GET', '/apps/app2')), [403, 200]);

  const other = await role('Pris', [on('app1', 'read')]);
  assert.equal((await update('PRIS', [])).status, 409);
  assert.equal((await update(' ', [])).status, 400);
  assert.equal((await admin('DELETE', `/roles/${id}`)).status, 204);
  assert.deepEqual((await call('GET', '/apps')).body, []);
  assert.equal((await admin('DELETE', `/roles/${id}`)).status, 404);

  const give = (email, roles) => admin('PUT', `/users/${email}/roles`, { roles });
  assert.equal((await give('stagiaire@exemple.fr', [other])).status, 204);
  assert.deepEqual((await call('GET', '/apps')).body.map((a) => a.id), ['app1']);
  assert.equal((await give('stagiaire@exemple.fr', [])).status, 204);
  assert.deepEqual((await call('GET', '/apps')).body, []);
  assert.equal((await give('inconnu@exemple.fr', [other])).status, 404);

  await admin('DELETE', '/users/stagiaire@exemple.fr');
  assert.equal((await call('GET', '/apps')).status, 401);
});

test('il reste toujours un administrateur', async () => {
  const { body: roles } = await admin('GET', '/roles');
  const administrator = roles.find((r) => r.admin);
  const simple = await role('Simple', [on('app1', 'read')]);
  const lose = (call, email) => [
    call('PUT', `/users/${email}/roles`, { roles: [simple] }),
    call('DELETE', `/users/${email}`),
    call('DELETE', `/roles/${administrator.id}`),
    call('PUT', `/roles/${administrator.id}`, { name: 'Déchu', admin: false, permissions: [] }),
  ];
  assert.deepEqual(await statuses(...lose(admin, 'moi@exemple.fr')), [409, 409, 409, 409]);
  assert.equal((await admin('GET', '/users')).status, 200);

  // Deux administrateurs se retirent l'un l'autre au même instant : l'un des deux reste.
  const pair = ['duo1@exemple.fr', 'duo2@exemple.fr'];
  const calls = [await joinAs(pair[0], administrator.id), await joinAs(pair[1], administrator.id)];
  const results = await statuses(
    calls[0]('DELETE', `/users/${pair[1]}`),
    calls[1]('DELETE', `/users/${pair[0]}`),
  );
  assert.equal(results.filter((status) => status === 204).length, 1, results.join(' '));
  const left = (await admin('GET', '/users')).body.filter((u) => pair.includes(u.email));
  assert.equal(left.length, 1);
});
