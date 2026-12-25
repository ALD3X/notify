import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  clearAlerts,
  eventually,
  joinAs,
  mailsTo,
  on,
  openAlerts,
  role,
} from '../service.mjs';
import { addRule, alertMails, report, settle } from './setup.mjs';

test('une alerte prévient les bonnes personnes, une seule fois, puis dit quand c’est fini', async () => {
  await clearAlerts();
  const { body: before } = await admin('GET', '/alerting');
  assert.deepEqual(
    before.rules.map(({ name, level, everywhere, byEmail }) => ({ name, level, everywhere, byEmail })),
    [{ name: 'Erreurs, pour les administrateurs', level: 'error', everywhere: true, byEmail: true }],
  );

  // Sans expéditeur, aucun email d'alerte ne part.
  await report('app1', { level: 'error', title: 'Trop tôt' });
  await settle();
  assert.deepEqual(alertMails('moi@exemple.fr'), []);
  await clearAlerts();
  const settings = { senderName: 'Alertes', senderEmail: 'alertes@exemple.fr', dashboardUrl: 'https://notif.exemple.fr/' };
  assert.equal((await admin('PUT', '/alerting/settings', settings)).status, 204);

  const support = await role('Support', [on('app1', 'read')]);
  await joinAs('support@exemple.fr', support);
  await joinAs('ailleurs@exemple.fr', await role('Ailleurs', [on('app2', 'read')]));
  await addRule({
    name: 'Support app1',
    everywhere: false,
    apps: ['app1', 'app2'],
    roles: [support],
    users: ['support@exemple.fr', 'ailleurs@exemple.fr'], // déjà visée par son rôle
    byEmail: true,
  });

  await report('app1', { level: 'warn', key: 'stock', title: 'Stock bas', detail: '3 <restants>' });
  const [mail] = await eventually(() => {
    const found = mailsTo('support@exemple.fr');
    return found.length && found;
  }, "l'email du support");
  assert.equal(mail.subject, '[Avertissement] app1 : Stock bas');
  assert.deepEqual(mail.from, { email: 'alertes@exemple.fr', name: 'Alertes' });
  assert.deepEqual(mail.content.map((c) => c.type), ['text/plain', 'text/html']);
  assert.match(mail.content[1].value, /3 &lt;restants&gt;/);
  const [alert] = await openAlerts();
  assert.match(mail.content[1].value, new RegExp(`https://notif.exemple.fr/alerts/${alert.id}`));

  await report('app1', { level: 'warn', key: 'stock', title: 'Stock bas' });
  await settle();
  assert.equal(alertMails('support@exemple.fr').length, 1, 'une répétition ne dérange pas');
  // Elle n'a pas le droit de lire app1 : la règle ne le lui montre pas.
  assert.deepEqual(alertMails('ailleurs@exemple.fr'), []);
  assert.deepEqual(alertMails('moi@exemple.fr'), [], 'un avertissement est sous le seuil des administrateurs');

  await report('app1', { level: 'critical', key: 'stock', title: 'Stock vide' });
  await eventually(() => alertMails('moi@exemple.fr').length, "l'email des administrateurs");
  await eventually(() => alertMails('support@exemple.fr').length === 2, "l'aggravation");
  assert.deepEqual(alertMails('moi@exemple.fr'), ['[Critique] app1 : Stock vide']);
  assert.equal(alertMails('support@exemple.fr')[1], '[Aggravée, critique] app1 : Stock vide');

  await admin('POST', `/alerts/${alert.id}/resolve`);
  await eventually(() => alertMails('support@exemple.fr').length === 3, 'la fin');
  assert.equal(alertMails('support@exemple.fr')[2], '[Résolue] app1 : Stock vide');
  await settle();
  assert.equal(alertMails('moi@exemple.fr').length, 1, 'qui ferme une alerte le sait déjà');

  const { body: details } = await admin('GET', `/alerts/${alert.id}`);
  const known = ['moi@exemple.fr', 'support@exemple.fr', 'ailleurs@exemple.fr'];
  assert.deepEqual(
    details.deliveries
      .filter((d) => known.includes(d.target))
      .map((d) => [d.kind, d.via, d.target, Boolean(d.sentAt)])
      .sort(),
    [
      ['opened', 'email', 'moi@exemple.fr', true],
      ['opened', 'email', 'support@exemple.fr', true],
      ['raised', 'email', 'support@exemple.fr', true],
      ['resolved', 'email', 'support@exemple.fr', true],
    ],
  );
});
