import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  clearAlerts,
  db,
  emailOf,
  eventually,
  openAlerts,
  problems,
  settled,
} from '../service.mjs';
import { from, link, microsoft, registration, write } from './setup.mjs';

test('un secret expiré fait attendre les emails jusqu’au nouveau', async () => {
  await clearAlerts();
  microsoft.secret = 'nouveau~secret';
  microsoft.revoked.add(microsoft.tokens.at(-1).token);
  await write('lea@dvgroup.fr', 'patient');
  const [alert] = await eventually(async () => {
    const alerts = await openAlerts();
    return alerts.length && alerts;
  }, "l'alerte");
  assert.deepEqual([alert.app, alert.key, alert.level], [null, 'refused:microsoft', 'critical']);
  assert.match(alert.detail, /le secret est faux/);
  assert.equal((await emailOf('patient')).status, 'queued');

  const renewed = { ...registration, secret: 'nouveau~secret' };
  assert.equal((await admin('PUT', '/microsoft', renewed)).status, 204);
  assert.deepEqual(await problems(), [], 'réglée par le nouveau secret');
  assert.equal((await settled('patient')).email.status, 'sent');
});

test("l'essai part vraiment, vers la personne qui le demande", async () => {
  const run = (from) => admin('POST', '/microsoft/test', { from });
  assert.equal((await link()).testedAt, null);
  const refused = await run('fermee@dvgroup.fr');
  assert.equal(refused.status, 400);
  assert.match(refused.body.message, /ne laisse pas le service écrire depuis cette boîte/);
  assert.equal((await link()).testedAt, null);

  assert.equal((await run('Support@dvgroup.fr')).status, 204);
  assert.partialDeepStrictEqual(from('support@dvgroup.fr').at(-1), {
    to: 'moi@exemple.fr',
    subject: 'Essai de Microsoft 365',
  });
  const { testedAt } = await link();
  assert.ok(Date.now() - new Date(testedAt).getTime() < 5_000);
  await admin('PUT', '/microsoft', { ...registration, secret: 'nouveau~secret' });
  assert.equal((await link()).testedAt, testedAt, 'un nouveau secret garde les boîtes ouvertes');

  // Il relit aussi les droits : ils ont pu changer chez Microsoft.
  microsoft.roles = ['Mail.Send'];
  await run('support@dvgroup.fr');
  assert.equal((await link()).everywhere, true);
  microsoft.roles = undefined;
  await run('support@dvgroup.fr');
  assert.equal((await link()).everywhere, false);
});

test('les statistiques mettent à part les emails sans suivi', async () => {
  const { body } = await admin('GET', '/stats?app=app1');
  const { rows } = await db.query(
    `SELECT count(*) FILTER (WHERE via = 'microsoft')::int AS microsoft, count(*)::int AS email
     FROM notifications WHERE app_id = 'app1' AND channel = 'email' AND status = 'sent'`,
  );
  assert.partialDeepStrictEqual(body.totals, { ...rows[0], backup: 0 });
  assert.ok(rows[0].microsoft > 0 && rows[0].microsoft < rows[0].email);
  assert.equal(body.events.find((e) => e.channel === 'email').microsoft, rows[0].microsoft);
});
