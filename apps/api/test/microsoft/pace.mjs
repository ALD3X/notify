import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  clearAlerts,
  db,
  eventually,
  openAlerts,
  problems,
  raised,
  send,
  services,
  settled,
} from '../service.mjs';
import { from, microsoft, open, write } from './setup.mjs';

test("l'expéditeur d'une app peut être une adresse partagée", async () => {
  const sender = (senderEmail, provider) =>
    admin('PATCH', '/apps/app2', { senderName: 'Support', senderEmail, provider });
  const refused = await sender('support@dvgroup.fr', 'microsoft');
  assert.equal(refused.status, 400);
  assert.match(refused.body.message, /un administrateur doit d'abord lui ouvrir cette adresse/);

  await open('app2', 'support@dvgroup.fr');
  assert.equal((await sender('Support@dvgroup.fr', 'microsoft')).status, 204);
  await send('app2', { userId: 'partage', email: 'partage@exemple.fr' });
  assert.equal((await settled('partage')).email.status, 'sent');
  assert.equal(from('support@dvgroup.fr').at(-1).from, 'Support <Support@dvgroup.fr>');
  assert.deepEqual((await admin('GET', '/microsoft')).body.apps[1], {
    id: 'app2',
    senders: ['support@dvgroup.fr'],
    sender: 'Support@dvgroup.fr',
  });

  const closing = await open('app2');
  assert.equal(closing.status, 409);
  assert.match(closing.body.message, /Changez d'abord son expéditeur/);
  // Un ancien dashboard ne connaît pas provider : il ne change que l'adresse.
  assert.equal((await sender('autre@dvgroup.fr')).status, 400);
  assert.equal((await sender('no-reply@app2.fr', 'sendgrid')).status, 204);
  assert.equal((await open('app2')).status, 204);
});

test('une boîte envoie à son rythme, sans retarder les autres', async () => {
  const usual = services.turns.step;
  services.turns.step = 0.6;
  const start = Date.now();
  for (let i = 0; i < 7; i++) await write('masse@dvgroup.fr', `masse${i}`);
  await write('calme@dvgroup.fr', 'calme');
  await send('app1', { userId: 'sendgrid', email: 'sendgrid@exemple.fr' });
  await Promise.all([settled('calme'), settled('sendgrid')]);
  assert.ok(from('masse@dvgroup.fr').length < 7, 'les autres sont déjà partis');
  await eventually(() => from('masse@dvgroup.fr').length === 7, 'tous les emails de cette boîte');
  const sent = from('masse@dvgroup.fr').map((mail) => mail.at - start);
  assert.ok(sent[3] < 600, `quatre à la suite : ${sent}`);
  assert.ok(sent[6] >= 1_700, `puis un toutes les 0,6 s : ${sent}`);
  const { rows } = await db.query("SELECT max(attempts) FROM notifications WHERE user_id LIKE 'masse_'");
  await settled('masse6');
  assert.equal(rows[0].max <= 1, true, "attendre son tour n'est pas un échec");
  services.turns.step = usual;
});

test('une saturation chez Microsoft fait attendre la boîte, puis tout repart', async () => {
  await write('saturee@dvgroup.fr', 'sature');
  assert.equal((await settled('sature')).email.status, 'sent');
  const [refused, sent] = microsoft.calls.filter((call) => call.mailbox === 'saturee@dvgroup.fr');
  assert.ok(sent.at - refused.at >= 900, `${sent.at - refused.at} ms d'attente`);
});

test('une boîte refusée échoue tout de suite, et alerte sans la nommer', async () => {
  await clearAlerts();
  await write('fermee@dvgroup.fr', 'ferme');
  const { email } = await settled('ferme');
  assert.equal(email.status, 'failed');
  assert.match(email.error, /ne laisse pas le service écrire depuis cette boîte/);
  await raised('refused:mailbox');
  const alerts = await openAlerts();
  assert.deepEqual(alerts.map(({ app, key, level }) => [app, key, level]), [['app1', 'refused:mailbox', 'error']]);
  assert.doesNotMatch(JSON.stringify(alerts), /fermee@/);
  const { rows } = (await admin('GET', '/notifications?app=app1&search=ferme')).body;
  assert.equal(rows.find((row) => row.channel === 'email').sender, 'fermee@dvgroup.fr', 'le journal le dit');

  // Un autre email peut partir : cela ne dit rien de cette boîte.
  await write('support@dvgroup.fr', 'apres');
  await settled('apres');
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'refused:mailbox', 'error']]);
});
