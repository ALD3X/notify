import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, eventually, fakes, services, settled } from '../service.mjs';
import { fakeSmtp } from '../smtp.mjs';
import { mail, stateOf } from './setup.mjs';

// --- Serveur de secours -----------------------------------------------------------------

test('SendGrid en panne, les emails partent par le secours, et une alerte le dit', async () => {
  const smtp = await fakeSmtp();
  process.env.SMTP_URL = smtp.url;
  fakes.down = true;
  try {
    await mail('rose');
    assert.equal((await settled('rose')).email.status, 'sent');
    assert.match(smtp.mails[0], /^To: rose@exemple\.fr$/m);
    const { via, error } = (await admin('GET', '/notifications?app=app1&search=rose&period=7')).body.rows[0];
    assert.deepEqual([via, error], ['smtp', 'SendGrid 503 : en panne']);
    await services.watcher.check();
    const alert = async (key) =>
      (await admin('GET', '/alerts')).body.rows.find((a) => a.key === key);
    assert.match((await alert('fallback')).detail, /^1 en 5 minutes\. Cause : SendGrid 503 : en panne\./);
    assert.equal(await alert('backup'), undefined);

    // Le secours tombe à son tour : le message attend, et l'équipe est prévenue.
    smtp.close();
    const { closeBackup } = await import('../../dist/smtp.js');
    closeBackup();
    process.env.SMTP_URL = 'smtp://127.0.0.1:1';
    await mail('paul');
    const waiting = await eventually(async () => (await stateOf('paul')).error, 'le premier échec');
    assert.match(waiting, /^SendGrid 503 : en panne\. Serveur de secours : .*ECONNREFUSED/);
    assert.equal((await stateOf('paul')).status, 'queued');
    services.mailChecks.backupChecked = 0;
    await services.watcher.check();
    assert.match((await alert('backup')).detail, /Vérifiez SMTP_URL/);
  } finally {
    fakes.down = false;
    delete process.env.SMTP_URL;
    smtp.close();
  }
  assert.equal((await settled('paul')).email.status, 'sent');
  assert.equal((await stateOf('paul')).via, null);
});
