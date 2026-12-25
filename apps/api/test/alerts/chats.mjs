import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  callsTo,
  clearAlerts,
  db,
  eventually,
  openAlerts,
  removeRules,
  worldUrl,
} from '../service.mjs';
import { addRule, report, settle } from './setup.mjs';

test('Teams, Slack et les autres outils reçoivent leur format, et leur adresse reste secrète', async () => {
  await clearAlerts();
  await removeRules();
  const add = async (name, kind, path) =>
    (await admin('POST', '/alerting/channels', { name, kind, url: worldUrl(path) })).body.id;
  const channels = [
    await add('Astreinte', 'teams', '/teams/secret-1'),
    await add('Dev', 'slack', '/slack/secret-2'),
    await add('Suivi', 'webhook', '/outil/secret-3'),
    await add('En panne', 'slack', '/panne/secret-4'),
  ];
  const everything = JSON.stringify((await admin('GET', '/alerting')).body);
  const { rows: stored } = await db.query('SELECT * FROM alert_channels');
  assert.ok(!/secret-\d/.test(everything), "l'adresse ne ressort pas de l'API");
  assert.ok(!stored.some((c) => c.url.includes('secret')), "l'adresse est chiffrée en base");
  assert.equal(stored[0].host, new URL(worldUrl('/')).host);

  assert.equal((await admin('POST', `/alerting/channels/${channels[0]}/test`)).status, 204);
  assert.match(JSON.stringify(callsTo('/teams/secret-1')), /Ceci est un essai/);
  const failed = await admin('POST', `/alerting/channels/${channels[3]}/test`);
  assert.equal(failed.status, 400);
  assert.match(failed.body.message, /^L'essai n'est pas parti : 127\.0\.0\.1:\d+ a répondu 500 réponse du salon\.$/);

  await addRule({ name: 'Partout', channels });
  await report('app1', { level: 'error', title: 'Panne A' });
  await report('app2', { level: 'critical', title: 'Panne B' });
  await eventually(() => callsTo('/outil/secret-3').length, 'le webhook');
  await eventually(() => callsTo('/teams/secret-1').length === 2 && callsTo('/slack/secret-2').length, 'les salons');

  // Deux alertes au même instant ne font qu'un message.
  assert.deepEqual(callsTo('/outil/secret-3')[0].alerts.map((a) => a.title), ['Panne B', 'Panne A']);
  assert.equal(callsTo('/slack/secret-2').length, 1);
  assert.match(callsTo('/slack/secret-2')[0].text, /^\*Critique, app2\*\n<https:\/\/notif\.exemple\.fr\/alerts\//);
  const card = callsTo('/teams/secret-1')[1].attachments[0].content;
  assert.deepEqual([card.type, card.body.length], ['AdaptiveCard', 2]);

  // Le salon en panne n'empêche pas les autres. Il sera réessayé, et l'erreur se voit.
  const [critical] = await openAlerts();
  const { body } = await eventually(async () => {
    const alert = await admin('GET', `/alerts/${critical.id}`);
    return alert.body.deliveries.some((d) => d.error) && alert;
  }, "l'erreur du salon en panne");
  const broken = body.deliveries.find((d) => d.target === 'En panne');
  assert.match(broken.error, /a répondu 500/);
  assert.equal(broken.sentAt, null);
  const before = callsTo('/panne/secret-4').length;
  await settle();
  assert.equal(callsTo('/panne/secret-4').length, before, 'pas avant 30 secondes');
  await db.query('UPDATE alert_deliveries SET due_at = now() WHERE sent_at IS NULL');
  await settle();
  assert.equal(callsTo('/panne/secret-4').length, before + 1);
  const listed = (await admin('GET', '/alerting')).body.channels;
  assert.match(listed.find((c) => c.name === 'En panne').lastError, /500/);
  assert.equal(listed.find((c) => c.name === 'Dev').lastError, null);

  const wrong = await admin('POST', '/alerting/channels', { name: 'x', kind: 'teams', url: 'ftp://x' });
  assert.deepEqual(
    [wrong.status, wrong.body.message],
    [400, ["Cette adresse n'est pas valide. Elle commence par https://."]],
  );
  for (const id of channels) await admin('DELETE', `/alerting/channels/${id}`);
});
