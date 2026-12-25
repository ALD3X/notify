import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  clearAlerts,
  db,
  eventually,
  joinAs,
  keys,
  on,
  openAlerts,
  removeRules,
  request,
  role,
} from '../service.mjs';
import { addRule, alertMails, report, settle } from './setup.mjs';

test("une personne dont l'accès est retiré n'apprend plus rien", async () => {
  await clearAlerts();
  await removeRules();
  const support = await role('Support de passage', [on('app1', 'read')]);
  await joinAs('passage@exemple.fr', support);
  await addRule({ name: 'Passage', roles: [support], users: ['moi@exemple.fr'], byEmail: true });
  const start = alertMails('moi@exemple.fr').length;
  await report('app1', { level: 'error', key: 'court', title: 'Souci court' });
  await eventually(() => alertMails('passage@exemple.fr').length, "l'email");
  assert.equal((await admin('DELETE', '/users/passage@exemple.fr')).status, 204);
  await request('POST', '/alerts/resolve', { key: keys.app1, body: { key: 'court' } });
  await eventually(() => alertMails('moi@exemple.fr').length === start + 2, 'la fin, pour qui reste');
  await settle();
  assert.equal(alertMails('passage@exemple.fr').length, 1);
});

test("une règle peut attendre, puis relancer tant que personne ne s'en occupe", async () => {
  await clearAlerts();
  await removeRules();
  await addRule({ name: 'Astreinte', afterMinutes: 15, repeatMinutes: 30, users: ['moi@exemple.fr'], byEmail: true });
  const start = alertMails('moi@exemple.fr').length;
  const sent = () => alertMails('moi@exemple.fr').slice(start);

  await report('app1', { level: 'error', title: 'Import en panne' });
  await settle();
  assert.deepEqual(sent(), []);
  await db.query("UPDATE alerts SET opened_at = now() - interval '16 minutes'");
  await settle();
  assert.deepEqual(sent(), ['[Erreur] app1 : Import en panne']);

  const later = (minutes) =>
    db.query('UPDATE alert_notices SET sent_at = sent_at - make_interval(mins => $1)', [minutes]);
  await later(29);
  await settle();
  assert.equal(sent().length, 1);
  await later(1);
  await settle();
  await later(30);
  await settle();
  assert.deepEqual(sent().slice(1), Array(2).fill('[Toujours en cours, erreur] app1 : Import en panne'));

  const [alert] = await openAlerts();
  await admin('POST', `/alerts/${alert.id}/acknowledge`);
  await later(60);
  await settle();
  assert.equal(sent().length, 3, "quelqu'un s'en occupe : plus de relance");

  // Prise en charge avant la fin du délai : la règle n'a plus à prévenir.
  await clearAlerts();
  await report('app1', { level: 'error', title: 'Vite réglé' });
  await admin('POST', `/alerts/${(await openAlerts())[0].id}/acknowledge`);
  await db.query("UPDATE alerts SET opened_at = now() - interval '1 hour'");
  await settle();
  assert.equal(sent().length, 3);
});
