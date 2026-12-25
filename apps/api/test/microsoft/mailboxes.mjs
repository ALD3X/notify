import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addDevice,
  admin,
  clearAlerts,
  emailOf,
  mailsTo,
  problems,
  raised,
  send,
  settled,
} from '../service.mjs';
import { from, microsoft, open, write } from './setup.mjs';

test('une adresse qui n’est pas ouverte est refusée, sans la nommer dans l’alerte', async () => {
  await clearAlerts();
  const { status, body } = await write('lea@dvgroup.fr', 'refusee');
  assert.equal(status, 403);
  assert.match(body.message, /n'a pas le droit d'écrire depuis lea@dvgroup\.fr/);
  assert.equal(await emailOf('refusee'), undefined);
  const alert = await raised('refused:sender');
  assert.deepEqual([alert.app, alert.key, alert.level], ['app1', 'refused:sender', 'error']);
  assert.doesNotMatch(alert.title + alert.detail, /lea@/);
  assert.equal((await write('pas une adresse', 'refusee')).status, 400);
  await raised('refused:call');

  assert.equal((await open('app1', 'support@dvgroup.fr', '@dvgroup.fr')).status, 204);
  assert.deepEqual(await problems(), [['app1', 'refused:call', 'warn']], "l'autre est réglée");
});

test("l'email part de la boîte de la personne, et le push reste celui de l'app", async () => {
  await admin('PUT', '/apps/app1/style', { color: '#17223e', footer: '', replyTo: 'aide@app1.fr' });
  await addDevice('app1', 'client', 'ok-client');
  const { status } = await write('Lea@DVGroup.fr', 'client');
  assert.equal(status, 202);
  const { email, push } = await settled('client');
  assert.deepEqual([email.status, push.status], ['sent', 'sent']);
  const [mail] = from('lea@dvgroup.fr');
  assert.partialDeepStrictEqual(mail, {
    from: 'lea@dvgroup.fr',
    to: 'client@exemple.fr',
    subject: 'Colis 42',
    replyTo: undefined, // la réponse revient à Léa
  });
  assert.match(mail.html, /<p>Léa<\/p>/);
  assert.equal(mailsTo('client@exemple.fr').length, 0, 'rien par SendGrid');

  const { rows } = (await admin('GET', '/notifications?app=app1&search=client')).body;
  const byChannel = Object.fromEntries(rows.map((row) => [row.channel, [row.via, row.sender]]));
  assert.deepEqual(byChannel, { email: ['microsoft', 'lea@dvgroup.fr'], push: [null, null] });

  // On retrouve aussi ce qu'une personne a envoyé.
  const { body: byLea } = await admin('GET', '/notifications?app=app1&search=LEA@dvgroup.fr');
  assert.deepEqual(byLea.rows.map((row) => [row.userId, row.channel]), [['client', 'email']]);

  // Sans from, rien ne change.
  await send('app1', { userId: 'habituel', email: 'habituel@exemple.fr' });
  await settled('habituel');
  assert.equal(mailsTo('habituel@exemple.fr').length, 1);
});

test('un même jeton sert à tous les emails', async () => {
  const before = microsoft.tokens.length;
  await Promise.all(['j1', 'j2', 'j3'].map((user) => write(`${user}@dvgroup.fr`, user)));
  await Promise.all(['j1', 'j2', 'j3'].map(settled));
  assert.equal(microsoft.tokens.length, before);

  // Révoqué avant l'heure, il est remplacé sans perdre l'email.
  microsoft.revoked.add(microsoft.tokens.at(-1).token);
  await write('j4@dvgroup.fr', 'j4');
  assert.equal((await settled('j4')).email.status, 'sent');
  assert.equal((await emailOf('j4')).attempts, 1);
  assert.equal(microsoft.tokens.length, before + 1);
});
