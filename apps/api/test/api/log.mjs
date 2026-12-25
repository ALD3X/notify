import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { admin, app, db, joinAs, keys, request, role } from '../service.mjs';

test('le journal se filtre, se parcourt et ne montre pas le contenu des messages', async () => {
  const log = async (query) => (await admin('GET', `/notifications?period=7&${query}`)).body;
  const byUser = await log('search=suivi1');
  assert.deepEqual(byUser.rows.map((r) => r.channel).sort(), ['email', 'push']);
  assert.deepEqual((await log('search=SUIVI1@exemple.fr')).rows.map((r) => r.channel), ['email']);
  assert.equal((await log('state=rejected')).rows[0].rejectReason, 'Invalid Address');
  assert.ok((await log('state=failed&channel=push')).rows.every((r) => r.error));
  assert.ok((await log('app=app2')).rows.every((r) => r.app === 'app2'));
  assert.ok(!('title' in byUser.rows[0]) && !('body' in byUser.rows[0]) && !('data' in byUser.rows[0]));

  await db.query(
    `INSERT INTO notifications
       (app_id, user_id, event, channel, idempotency_key, title, body, status, created_at)
     SELECT 'app1', 'pages', 'liste', 'push', 'liste' || n, '', '', 'sent', now() - interval '1 minute'
     FROM generate_series(1, 120) AS n`,
  );
  const seen = [];
  let page = await log('event=liste');
  for (;;) {
    seen.push(...page.rows.map((r) => r.id));
    if (!page.next) break;
    page = await log(`event=liste&before=${page.next}`);
  }
  assert.equal(seen.length, 120);
  assert.equal(new Set(seen).size, 120);
  assert.equal((await request('GET', '/admin/notifications', { key: keys.app1 })).status, 401);
});

// --- Personnes, rôles et droits -------------------------------------------------------

test("aucune route de l'administration n'est ouverte à une personne sans rôle", async () => {
  const nobody = await role('Rien', []);
  const call = await joinAs('personne@exemple.fr', nobody);
  // Celles de la connexion, et celles où chacun ne trouve que ce que ses droits montrent.
  const open = [
    'GET /admin/login',
    'POST /admin/login',
    'POST /admin/sso/start',
    'POST /admin/sso/finish',
    'POST /admin/invitation',
    'POST /admin/invitation/accept',
    'POST /admin/logout',
    'GET /admin/session',
    'PUT /admin/account/password',
    'GET /admin/stats',
    'GET /admin/notifications',
    'GET /admin/apps',
    'GET /admin/alerts',
    'GET /admin/alerts/:alertId',
    'POST /admin/alerts/:alertId/acknowledge',
    'POST /admin/alerts/:alertId/resolve',
    'GET /admin/account/devices',
    'POST /admin/account/devices',
    'DELETE /admin/account/devices/:deviceId',
  ];
  const routes = app
    .getHttpAdapter()
    .getInstance()
    .router.stack.filter((layer) => layer.route?.path.startsWith('/admin'))
    .flatMap(({ route }) =>
      Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`),
    );
  assert.ok(routes.length > 25, `${routes.length} routes trouvées`);
  assert.deepEqual(open.filter((route) => !routes.includes(route)), []);

  for (const route of routes.filter((r) => !open.includes(r))) {
    const [method, path] = route.split(' ');
    const url = path.replace(':id', 'app1').replace(/:\w+/g, randomUUID());
    const body = method === 'GET' ? undefined : {};
    assert.equal((await call(method, url.replace('/admin', ''), body)).status, 403, route);
    assert.equal((await request(method, url, { body })).status, 401, route);
  }

  assert.deepEqual((await call('GET', '/apps')).body, []);
  assert.deepEqual((await call('GET', '/stats')).body.apps, []);
  assert.equal((await call('GET', '/stats')).body.totals, null);
  assert.deepEqual((await call('GET', '/notifications')).body.rows, []);
});
