import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, db } from '../service.mjs';

test('découpe les périodes dans le fuseau du dashboard et compare à durée égale', async () => {
  const id = 'periodes';
  await admin('POST', '/apps', { id, senderName: '', senderEmail: 'a@periodes.fr' });
  // Des instants connus, exprimés en heure de Paris.
  const at = (sql) =>
    db.query(
      `INSERT INTO notifications
         (app_id, user_id, event, channel, idempotency_key, title, body, status, created_at, sent_at)
       SELECT '${id}', 'u', 'e', 'email', gen_random_uuid()::text, '', '', 'sent', at, at
       FROM (SELECT ${sql} AS at) AS t`,
    );
  const local = "(now() AT TIME ZONE 'Europe/Paris')";
  const midnight = `${local}::date::timestamp AT TIME ZONE 'Europe/Paris'`;
  const stats = async (query) => {
    const { status, body } = await admin('GET', `/stats?app=${id}&${query}`);
    assert.equal(status, 200, query);
    return { ...body, sent: body.totals?.email ?? 0, before: body.previous?.email ?? 0 };
  };

  await at('now()');
  await at("now() - interval '61 minutes'");
  const live = await stats('period=live');
  assert.deepEqual([live.sent, live.before], [1, 1]);
  assert.equal(live.period.bucket, 'minute');
  assert.equal(live.apps[0].series.length, 60);
  assert.equal(live.apps[0].series.at(-1).email, 1);

  await at(`${midnight} - interval '1 second'`); // hier, une seconde avant minuit
  await at(`${midnight} - interval '1 day'`); // hier à minuit
  await at(`(${local} - interval '7 days') AT TIME ZONE 'Europe/Paris' - interval '1 minute'`);
  await at("timestamptz '2026-03-28 23:30:00+00'"); // le 29 mars à Paris, jour du passage à l'heure d'été
  await at("timestamptz '2026-03-29 21:59:59+00'"); // le 29 mars à 23:59:59
  await at("timestamptz '2026-03-29 22:00:00+00'"); // déjà le 30

  const today = await stats('period=today');
  assert.equal(today.apps[0].series.length, 24);
  assert.match(today.apps[0].series[0].at, /T00:00$/);
  // Hier à minuit compte dans la comparaison. 23:59:59 n'y est que si la journée est finie.
  assert.equal(today.before, 1);

  const week = await stats('period=7');
  assert.equal(week.apps[0].series.length, 7);
  assert.equal(week.sent, 4);
  assert.equal(week.before, 1);

  const change = await stats('from=2026-03-29&to=2026-03-29');
  assert.deepEqual([change.sent, change.period.bucket], [2, 'hour']);
  assert.equal((await stats('from=2026-03-29&to=2026-03-30')).sent, 3);
  assert.equal((await stats('from=2026-01-01&to=2026-12-31')).period.bucket, 'week');

  const refused = async (query) => (await admin('GET', `/stats?${query}`)).status;
  assert.equal(await refused('from=2026-02-31&to=2026-03-01'), 400);
  assert.equal(await refused('from=2026-03-02&to=2026-03-01'), 400);
  assert.equal(await refused('from=2026-03-02'), 400);
  assert.equal(await refused('from=2024-01-01&to=2026-01-01'), 400);
  assert.equal(await refused('period=12'), 400);
  await admin('DELETE', `/apps/${id}`);
});
