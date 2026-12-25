import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, joinAs, on, role, statuses } from '../service.mjs';

test('un rôle limite ce que la personne voit et fait, app par app', async () => {
  const reader = await joinAs('lecture@exemple.fr', await role('Lecture app1', [on('app1', 'read')]));
  assert.partialDeepStrictEqual((await reader('GET', '/session')).body, {
    email: 'lecture@exemple.fr',
    admin: false,
    createApps: false,
  });
  const none = { write: false, delete: false };
  assert.deepEqual((await reader('GET', '/apps')).body, [{ id: 'app1', paused: false, rights: none }]);
  const { body: stats } = await reader('GET', '/stats');
  assert.deepEqual(stats.apps.map((a) => a.id), ['app1']);
  for (const list of [stats.events, stats.causes, stats.users, stats.recent]) {
    assert.ok(list.length > 0);
    assert.ok(list.every((row) => row.app === 'app1'));
  }
  const only1 = (await admin('GET', '/stats?app=app1')).body;
  assert.deepEqual([stats.totals, stats.devices], [only1.totals, only1.devices]);
  const { body: log } = await reader('GET', '/notifications');
  assert.ok(log.rows.length > 0 && log.rows.every((row) => row.app === 'app1'));

  const { body: details } = await reader('GET', '/apps/app1');
  assert.deepEqual(details.rights, none);
  const message = { email: { title: 'x', body: 'y' } };
  const sender = { senderName: '', senderEmail: 'a@b.fr' };
  const refused = await reader('PUT', '/apps/app1/messages/x', message);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, 'Vos droits sur l\'app « app1 » ne permettent pas de la modifier.');
  assert.deepEqual(
    await statuses(
      reader('GET', '/apps/app2'),
      reader('GET', '/stats?app=app2'),
      reader('GET', '/notifications?app=app2'),
      reader('PATCH', '/apps/app1', sender),
      reader('POST', '/apps/app1/keys', { name: 'x' }),
      reader('DELETE', '/apps/app1/messages/order.shipped'),
      reader('DELETE', '/apps/app1'),
      reader('POST', '/apps', { id: 'pirate', ...sender }),
    ),
    Array(8).fill(403),
  );

  // Modifier donne aussi le droit de lire, mais pas celui de supprimer.
  const writer = await joinAs('edition@exemple.fr', await role('Édition app1', [on('app1', 'write')]));
  assert.deepEqual((await writer('GET', '/apps/app1')).body.rights, { write: true, delete: false });
  assert.deepEqual(
    await statuses(
      writer('PUT', '/apps/app1/messages/essai.droits', message),
      writer('DELETE', '/apps/app1/messages/essai.droits'),
      writer('PUT', '/apps/app2/messages/essai.droits', message),
      writer('POST', '/apps', { id: 'pirate', ...sender }),
    ),
    [204, 403, 403, 403],
  );

  // Les rôles s'ajoutent, et « toutes les apps » couvre aussi les prochaines.
  const cleaner = await joinAs(
    'menage@exemple.fr',
    await role('Lecture partout', [on(null, 'read')]),
    await role('Ménage app1', [on('app1', 'delete')]),
  );
  await admin('POST', '/apps', { id: 'app-suivante', ...sender });
  assert.deepEqual(
    await statuses(
      cleaner('GET', '/apps/app-suivante'),
      cleaner('DELETE', '/apps/app-suivante'),
      cleaner('DELETE', '/apps/app1/messages/essai.droits'),
      cleaner('PUT', '/apps/app1/messages/essai.droits', message),
    ),
    [200, 403, 204, 403],
  );
  await admin('DELETE', '/apps/app-suivante');

  // Pour ajouter une app, il faut pouvoir modifier toutes les apps, sans être administrateur.
  const chief = await joinAs('chef@exemple.fr', await role('Toutes les apps', [on(null, 'write')]));
  assert.equal((await chief('GET', '/session')).body.createApps, true);
  assert.deepEqual(
    await statuses(chief('POST', '/apps', { id: 'app-du-chef', ...sender }), chief('GET', '/users')),
    [201, 403],
  );
  await admin('DELETE', '/apps/app-du-chef');
});
