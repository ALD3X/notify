import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearAlerts, db, joinAs, on, openAlerts, role, statuses } from '../service.mjs';
import { report } from './setup.mjs';

test("chacun voit les alertes des apps qu'il peut lire, et les traite s'il peut les modifier", async () => {
  await clearAlerts();
  await report('app1', { level: 'error', title: 'Dans app1' });
  await report('app2', { level: 'log', title: 'Dans app2' });
  await db.query(`INSERT INTO alerts (key, reported, level, title, detail)
    VALUES ('redis', false, 'critical', 'Redis ne répond pas', '')`);

  const reader = await joinAs('veilleur@exemple.fr', await role('Veille app1', [on('app1', 'read')]));
  const writer = await joinAs('agent@exemple.fr', await role('Agent app1', [on('app1', 'write')]));
  const everywhere = await joinAs('tout@exemple.fr', await role('Tout voir', [on(null, 'read')]));
  const titles = async (call) => (await openAlerts(call)).map((a) => a.title);
  assert.deepEqual(await titles(reader), ['Dans app1']);
  assert.deepEqual(await titles(everywhere), ['Redis ne répond pas', 'Dans app1', 'Dans app2']);
  const waiting = async (call) => (await call('GET', '/session')).body.waitingAlerts;
  assert.equal(await waiting(everywhere), 2); // une simple info n'attend personne
  assert.equal(await waiting(reader), 1);

  const [redis, mine, other] = await openAlerts();
  assert.deepEqual((await openAlerts(reader)).map((a) => a.canChange), [false]);
  assert.deepEqual((await openAlerts(writer)).map((a) => a.canChange), [true]);
  const act = (call, alert, action) => call('POST', `/alerts/${alert.id}/${action}`);
  assert.deepEqual(
    await statuses(
      reader('GET', `/alerts/${mine.id}`),
      reader('GET', `/alerts/${other.id}`),
      writer('GET', `/alerts/${redis.id}`),
      act(reader, mine, 'acknowledge'),
      act(everywhere, redis, 'resolve'),
      act(writer, other, 'resolve'),
      act(writer, mine, 'acknowledge'),
    ),
    [200, 404, 404, 403, 403, 404, 204],
  );
  assert.equal((await openAlerts(reader))[0].acknowledgedBy, 'agent@exemple.fr');
  assert.equal(await waiting(reader), 0);

  // Plus grave que ce qui avait été pris en charge : quelqu'un doit la reprendre.
  await report('app1', { level: 'critical', title: 'Dans app1' });
  assert.equal((await openAlerts(reader))[0].acknowledgedBy, null);
  assert.equal((await act(writer, mine, 'resolve')).status, 204);
  assert.deepEqual(await titles(reader), []);
  const [done] = (await reader('GET', '/alerts?state=resolved&app=app1')).body.rows;
  assert.deepEqual([done.title, done.resolvedBy], ['Dans app1', 'agent@exemple.fr']);
});
