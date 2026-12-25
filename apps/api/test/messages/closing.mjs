import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  app,
  db,
  eventually,
  joinAs,
  mailsTo,
  on,
  role,
  services,
  settled,
  statuses,
} from '../service.mjs';
import { always, closed, mail, stateOf } from './setup.mjs';

test("un message que la fermeture surprend dans la file repart à l'ouverture", async () => {
  const { getQueueToken } = await import('@nestjs/bullmq');
  const queue = app.get(getQueueToken('email'));
  await queue.pause();
  await mail('surpris');
  // Directement en base : par l'API, les messages en attente seraient replacés.
  await db.query(
    `UPDATE apps SET opens_at = o, closes_at = o + interval '1 minute'
     FROM (SELECT CASE WHEN extract(hour FROM now() AT TIME ZONE 'Europe/Paris') < 12
       THEN time '20:00' ELSE time '01:00' END AS o) AS t WHERE id = 'app1'`,
  );
  await queue.resume();
  const held = await eventually(async () => {
    const row = await stateOf('surpris');
    return row.due_at > new Date() && row;
  }, 'la mise en attente');
  assert.deepEqual([held.status, held.error, held.attempts], ['queued', null, 0]);
  assert.deepEqual(mailsTo('surpris@exemple.fr'), []);

  // Redis perd tout : il est remis en file, toujours pour l'ouverture.
  await queue.obliterate({ force: true });
  await db.query("UPDATE notifications SET created_at = now() - interval '5 minutes' WHERE user_id = 'surpris'");
  await services.maintenance.requeue();
  const [job] = await queue.getDelayed();
  assert.equal(job.id, held.id);
  assert.ok(Math.abs(job.timestamp + job.delay - held.due_at) < 2_000);

  // Une personne peut l'envoyer sans attendre, si elle peut modifier l'app.
  const reader = await joinAs('lectrice@exemple.fr', await role('Lectrice', [on('app1', 'read')]));
  assert.deepEqual(
    await statuses(
      reader('POST', `/apps/app1/sends/${held.id}/now`),
      reader('PUT', '/apps/app1/hours', { from: null, to: null }),
      admin('POST', `/apps/app2/sends/${held.id}/now`), // pas son app : sans effet
    ),
    [403, 403, 204],
  );
  assert.equal((await stateOf('surpris')).status, 'queued');
  await admin('POST', `/apps/app1/sends/${held.id}/now`);
  assert.equal((await settled('surpris')).email.status, 'sent');
  await always();
});

test('un message sans intérêt à la prochaine ouverture ne part pas, et l’app le sait', async () => {
  await closed();
  const { body } = await mail('presse', { ttl: 60 });
  assert.equal(body[0].status, 'canceled');
  const { status, error } = await stateOf('presse');
  assert.deepEqual([status, error], ['canceled', 'Périmé avant la prochaine ouverture des envois']);
  await always();
});
