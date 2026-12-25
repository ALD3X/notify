import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIENT_ID, OBJECT_ID, SECRET, TENANT } from '../microsoft-registration.mjs';
import {
  admin,
  clearAlerts,
  db,
  emailOf,
  joinAs,
  on,
  problems,
  raised,
  removeRules,
  role,
} from '../service.mjs';
import { day, link, open, registration, write } from './setup.mjs';

test("sans Microsoft 365, une app ne peut pas choisir son expéditeur", async () => {
  await removeRules();
  await clearAlerts();
  assert.deepEqual((await admin('GET', '/microsoft')).body, {
    link: null,
    canSave: true,
    dryRun: false,
    apps: [
      { id: 'app1', senders: [], sender: null },
      { id: 'app2', senders: [], sender: null },
    ],
  });
  const { status, body } = await write('lea@dvgroup.fr', 'trop-tot');
  assert.equal(status, 409);
  assert.match(body.message, /auquel le service de notifications n'est pas relié/);
  await raised('refused:call');
  assert.deepEqual(await problems(), [['app1', 'refused:call', 'warn']]);
  assert.equal(await emailOf('trop-tot'), undefined, 'rien n’est enregistré');
});

test("l'inscription est vérifiée chez Microsoft, puis gardée chiffrée", async () => {
  const refused = async (change) => {
    const { status, body } = await admin('PUT', '/microsoft', { ...registration, ...change });
    assert.equal(status, 400);
    return [body.message].flat().join(' ');
  };
  assert.match(await refused({ secret: 'faux' }), /le secret est faux/);
  assert.match(await refused({ tenant: 'autre.fr' }), /cet annuaire n'existe pas/);
  assert.match(await refused({ clientId: 'pas-un-id' }), /L'ID d'application est une suite de 36/);
  assert.match(await refused({ expiresOn: '2027-02-31' }), /Indiquez la date d'expiration/);
  assert.match(await refused({ expiresOn: day(-1) }), /déjà passée/);
  assert.match(await refused({ secret: undefined }), /Collez la valeur du secret/);
  assert.equal(await link(), null);

  assert.equal((await admin('PUT', '/microsoft', registration)).status, 204);
  const saved = await link();
  assert.partialDeepStrictEqual(saved, {
    tenant: TENANT,
    clientId: CLIENT_ID,
    objectId: OBJECT_ID,
    everywhere: false,
    testedAt: null,
    expiresOn: day(180),
    savedBy: 'moi@exemple.fr',
  });
  assert.doesNotMatch(JSON.stringify(saved), new RegExp(SECRET));
  const { rows } = await db.query('SELECT secret FROM microsoft');
  assert.equal(rows[0].secret.includes(SECRET), false, 'illisible en base');

  // Corriger la date ne demande pas de retrouver le secret, que Microsoft ne montre qu'une fois.
  assert.equal(
    (await admin('PUT', '/microsoft', { ...registration, secret: '', expiresOn: day(90) })).status,
    204,
  );
  assert.equal((await link()).expiresOn, day(90));
  const { body: history } = await admin('GET', '/history');
  assert.deepEqual([history.rows[0].action, history.rows[0].target], ['microsoft.save', TENANT]);
});

test("seul un administrateur ouvre des adresses à une app", async () => {
  const writer = await joinAs('dev@exemple.fr', await role('Dev', [on('app1', 'read', 'write', 'delete')]));
  assert.equal((await writer('PUT', '/apps/app1/senders', { senders: ['@dvgroup.fr'] })).status, 403);
  assert.equal((await writer('GET', '/microsoft')).status, 403);

  for (const wrong of ['dvgroup.fr', 'lea@', 'lea@dvgroup', 'Léa <lea@dvgroup.fr>', 'a@b.fr,c@d.fr']) {
    assert.equal((await open('app1', wrong)).status, 400, wrong);
  }
  assert.equal((await open('app1', 'Support@DVGroup.fr', 'support@dvgroup.fr')).status, 204);
  const { body } = await writer('GET', '/apps/app1');
  assert.deepEqual([body.senders, body.provider, body.microsoft], [['support@dvgroup.fr'], 'sendgrid', true]);
});
