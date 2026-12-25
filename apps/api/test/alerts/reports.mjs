import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, clearAlerts, db, keys, openAlerts, request } from '../service.mjs';
import { report } from './setup.mjs';

test("une app signale un problème, et ses répétitions n'en font qu'une alerte", async () => {
  await clearAlerts();
  const problem = { level: 'warn', key: 'paiement', title: 'Paiement lent', detail: '4 s' };
  assert.equal((await report('app1', problem)).status, 202);
  await report('app1', { ...problem, level: 'error', title: 'Paiement en panne' });
  await report('app1', { ...problem, title: 'Paiement encore lent' });
  await report('app2', problem); // la même clé, mais une autre app

  const alerts = await openAlerts();
  assert.deepEqual(
    alerts.map(({ app, level, title, count }) => [app, level, title, count]),
    [
      ['app1', 'error', 'Paiement encore lent', 3], // le plus haut niveau atteint
      ['app2', 'warn', 'Paiement lent', 1],
    ],
  );
  const settle = (appId, key) => request('POST', '/alerts/resolve', { key: keys[appId], body: { key } });
  assert.equal((await settle('app2', 'paiement')).status, 204);
  assert.equal((await settle('app2', 'inconnue')).status, 204);
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app1']);
  await report('app2', problem);
  const ids = (await admin('GET', '/alerts?state=resolved')).body.rows.map((a) => a.id);
  assert.ok(!(await openAlerts()).some((a) => ids.includes(a.id)), 'un nouveau problème, une nouvelle alerte');

  // Une app ne remplace pas une alerte du service en reprenant sa clé.
  await db.query(`INSERT INTO alerts (app_id, key, reported, level, title, detail)
    VALUES ('app1', 'limit', false, 'critical', 'Envois suspendus', '')`);
  await report('app1', { level: 'log', key: 'limit', title: 'Tout va bien' });
  await settle('app1', 'limit');
  const [kept] = (await openAlerts()).filter((a) => a.key === 'limit');
  assert.deepEqual([kept.title, kept.reported], ['Envois suspendus', false]);

  for (const [body, message] of [
    [{ title: 'x' }, 'level vaut log, warn, error, critical'],
    [{ level: 'error', title: ' ' }, 'title est vide'],
    [{ level: 'fatal', title: 'x' }, 'level vaut log, warn, error, critical'],
  ]) {
    const refused = await report('app1', body);
    assert.deepEqual([refused.status, refused.body.message], [400, [message]]);
  }
  assert.equal((await request('POST', '/alerts', { key: 'faux', body: problem })).status, 401);
});

test("une app qui signale tout et n'importe quoi ne noie pas les autres alertes", async () => {
  await clearAlerts();
  for (let i = 0; i < 105; i++) await report('app1', { level: 'warn', title: `Commande ${i} ratée` });
  await report('app1', { level: 'error', title: 'Commande 3 ratée' }); // déjà ouverte
  const alerts = await openAlerts();
  assert.equal(alerts.length, 101);
  const rest = alerts.find((a) => a.key === 'trop-d-alertes');
  assert.equal(rest.count, 5);
  assert.match(rest.detail, /La dernière : Commande 104 ratée/);
  assert.equal(alerts[0].title, 'Commande 3 ratée');
});
