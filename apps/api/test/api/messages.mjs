import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import pg from 'pg';
import { addDevice, admin, adminDb, dbName, mailsTo, request } from '../service.mjs';

test('un message garde seulement les canaux activés', async () => {
  const path = '/apps/app2/messages/order.paid';
  const email = { title: 'Merci {{prénom}}', body: '<p>Reçu</p>' };
  const push = { title: 'Merci', body: 'Reçu' };
  const saved = async () =>
    (await admin('GET', '/apps/app2')).body.messages.find((m) => m.event === 'order.paid');

  assert.equal((await admin('PUT', path, { email, push })).status, 204);
  assert.partialDeepStrictEqual(await saved(), { email, push });
  await admin('PUT', path, { email: { ...email, title: 'Merci' }, push: null });
  assert.partialDeepStrictEqual(await saved(), { email: { title: 'Merci' }, push: null });

  const error = async (body, url = path) => (await admin('PUT', url, body)).body.message;
  assert.match(await error({}), /au moins un canal/);
  assert.deepEqual(await error({ email: { title: '', body: '<p>x</p>' } }), [
    "L'objet de l'email est vide.",
  ]);
  assert.match((await error({ push }, '/apps/app2/messages/commande payée'))[0], /Le nom de l'événement/);
  assert.match(await error({ push }, '/apps/inconnue/messages/x'), /n'existe pas/);

  await admin('DELETE', path);
  assert.equal(await saved(), undefined);
});

test("l'envoi de test passe par le chemin normal et rapporte l'erreur", async () => {
  const run = async (body) =>
    (await admin('POST', '/apps/app1/messages/order.shipped/test', body)).body;
  await addDevice('app1', 'u13', 'ok-u13');
  assert.deepEqual(
    await run({ email: 'essai@exemple.fr', userId: 'u13', data: { num: 7, prénom: 'Léa' } }),
    {
      dryRun: false,
      results: [
        { channel: 'email', status: 'sent', error: null },
        { channel: 'push', status: 'sent', error: null },
      ],
    },
  );
  assert.equal(mailsTo('essai@exemple.fr')[0].subject, 'Colis 7');

  const failed = await run({ email: 'refuse-essai@exemple.fr' });
  assert.deepEqual(failed.results[0], {
    channel: 'email',
    status: 'failed',
    error: 'SendGrid 403 : Unverified sender (from)',
  });
  assert.equal((await run({ email: 'faux' })).message[0], "L'adresse email n'est pas valide.");
});

test("les clés créées avant l'administration continuent de fonctionner", async () => {
  // Rejoue la dernière migration sur une base qui date d'avant.
  const name = `${dbName}_avant`;
  await adminDb.query(`CREATE DATABASE ${name}`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = name;
  const old = new pg.Pool({ connectionString: url.href });
  const sql = (file) => readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8');
  try {
    await old.query(sql('001_init.sql'));
    await old.query("INSERT INTO apps VALUES ('ancienne', 'empreinte', 'a@b.fr')");
    await old.query(sql('004_api_keys.sql'));
    const { rows } = await old.query('SELECT app_id, name, key_hash FROM api_keys');
    assert.deepEqual(rows, [
      { app_id: 'ancienne', name: "Clé d'origine", key_hash: 'empreinte' },
    ]);
  } finally {
    await old.end();
    await adminDb.query(`DROP DATABASE ${name}`);
  }
});

test('bloque les essais de mot de passe après 10 tentatives, même en parallèle', async () => {
  const body = { email: 'cible@exemple.fr', password: 'faux' };
  const results = await Promise.all(
    Array.from({ length: 14 }, () => request('POST', '/admin/login', { body })),
  );
  const count = (status) => results.filter((r) => r.status === status).length;
  assert.ok(count(401) <= 10, `${count(401)} essais acceptés`);
  assert.ok(count(429) >= 4);
});
