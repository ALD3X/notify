import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { admin, db, request, statuses } from '../service.mjs';
import { always, app1, BELL, closed, inbox, ring, write } from './setup.mjs';

test("un message est dans la cloche dès la demande, jusqu'à ce qu'il soit lu", async () => {
  await write('cloche', { inbox: BELL, link: '/colis/{{num}}' });
  await closed(); // la cloche n'a pas d'horaires
  const { body } = await ring('vera');
  assert.deepEqual(body.map(({ channel, status, dueAt }) => [channel, status, dueAt]), [['inbox', 'sent', undefined]]);
  const { unread, items, next } = await inbox('vera');
  assert.deepEqual([unread, next], [1, null]);
  const [{ id, at, ...item }] = items;
  assert.deepEqual(item, { event: 'cloche', title: 'Colis 1', body: '<b>1</b> en route', link: '/colis/1', read: false });
  assert.ok(Date.now() - new Date(at) < 5_000);
  assert.deepEqual((await inbox('autre')).items, []);

  const read = (userId, ids) => app1('POST', '/inbox/read', { userId, ids });
  await read('autre', [id]); // le message d'une autre personne
  assert.equal((await inbox('vera')).unread, 1);
  assert.equal((await read('vera', [id])).status, 204);
  const after = await inbox('vera');
  assert.deepEqual([after.unread, after.items[0].read], [0, true]);
  await ring('vera');
  await ring('vera');
  assert.equal((await inbox('vera')).unread, 2);
  await read('vera');
  assert.equal((await inbox('vera')).unread, 0);
  await always();

  // Il compte à part : ni envoi, ni délai.
  const { totals, events } = (await admin('GET', '/stats?app=app1&period=7')).body;
  assert.deepEqual([totals.inbox, totals.read], [3, 3]);
  const row = events.find((e) => e.event === 'cloche');
  assert.deepEqual([row.channel, row.sent, row.read, row.median], ['inbox', 3, 3, null]);
  const log = (await admin('GET', '/notifications?app=app1&channel=inbox&period=7')).body.rows;
  assert.ok(log.length === 3 && log.every((r) => r.readAt));

  assert.deepEqual(
    await statuses(
      app1('GET', '/inbox'),
      app1('GET', '/inbox?userId=vera&before=x'),
      app1('POST', '/inbox/read', { userId: 'vera', ids: ['x'] }),
      request('GET', '/inbox?userId=vera'),
    ),
    [400, 400, 400, 401],
  );
});

test("la cloche se lit page par page, sans ce qui est périmé ou effacé", async () => {
  for (let i = 1; i <= 23; i++) await ring('ugo', { data: { num: i } });
  await ring('ugo', { data: { num: 'périmé' }, ttl: 1 });
  await db.query("UPDATE notifications SET body = '' WHERE user_id = 'ugo' AND title = 'Colis 2'");
  await sleep(1_100);
  const first = await inbox('ugo');
  assert.deepEqual([first.items.length, first.items[0].title, first.unread], [20, 'Colis 23', 22]);
  const second = await inbox('ugo', first.next);
  assert.deepEqual([second.items.map((i) => i.title), second.next], [['Colis 3', 'Colis 1'], null]);
  await app1('DELETE', '/users', { userId: 'ugo' });
  assert.deepEqual((await inbox('ugo')).items, []);
});
