import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIENT_ID, SECRET, TENANT } from '../microsoft-registration.mjs';
import { admin, db, mailsTo, request, send, services, settled } from '../service.mjs';
import { b64, microsoft, pdf } from './setup.mjs';

test('un email part avec ses pièces jointes, gardées une fois et effacées ensuite', async () => {
  const files = [pdf(), { filename: 'note.bin', content: b64('abc'), contentType: 'application/x-note' }];
  assert.equal((await send('app1', { userId: 'pj', email: 'pj@exemple.fr', attachments: files })).status, 202);
  assert.equal((await settled('pj')).email.status, 'sent');
  assert.deepEqual(mailsTo('pj@exemple.fr')[0].attachments, [
    { content: files[0].content, type: 'application/pdf', filename: 'devis-é 12.pdf', disposition: 'attachment' },
    { content: files[1].content, type: 'application/x-note', filename: 'note.bin', disposition: 'attachment' },
  ]);
  await send('app1', { userId: 'pj2', email: 'pj2@exemple.fr', attachments: files });
  assert.equal((await db.query('SELECT FROM files')).rowCount, 2);
  await settled('pj2');
  const { rows } = (await admin('GET', '/notifications?app=app1&search=pj&channel=email')).body;
  assert.deepEqual(rows[0].files, ['devis-é 12.pdf', 'note.bin']);

  // En échec, il garde ses fichiers pour un renvoi. Parti, non.
  await send('app1', { userId: 'refuse', email: 'refuse@exemple.fr', attachments: [pdf(20)] });
  await settled('refuse');
  await db.query("UPDATE files SET created_at = now() - interval '2 hours'");
  await services.maintenance.purge();
  const { rows: left } = await db.query('SELECT length(data) AS size FROM files');
  assert.deepEqual(left, [{ size: 20 }]);
  assert.deepEqual((await admin('GET', '/notifications?app=app1&search=pj&channel=email')).body.rows[0].files.length, 2);
});

test('un fichier faux, trop gros ou mal nommé est refusé avant tout envoi', async () => {
  const attempt = (attachments, more) =>
    send('app1', { userId: 'faux', email: 'faux@exemple.fr', attachments, ...more });
  for (const [attachments, expected] of [
    [[{ filename: 'x.pdf', content: 'pas du base64 !' }], /n'est pas en base64/],
    [[{ filename: '../x.pdf', content: 'YQ==' }], /ni \/ ni caractère spécial/],
    [[{ filename: 'x\r\n.pdf', content: 'YQ==' }], /ni \/ ni caractère spécial/],
    [[pdf(5 * 1024 * 1024 + 1)], /dépassent 5 Mo/],
    [Array(11).fill(pdf()), /10 pièces jointes au plus/],
  ]) {
    const { status, body } = await attempt(attachments);
    assert.equal(status, 400);
    assert.match(String(body.message), expected);
  }
  assert.equal((await attempt([pdf(5 * 1024 * 1024)])).status, 202);
  const stranger = await request('POST', '/notify', { key: 'ntf_x', body: { x: 'y'.repeat(3e6) } });
  assert.equal(stranger.status, 401, 'refusé avant de lire son contenu');
});

test('par Microsoft 365, la pièce jointe voyage aussi', async () => {
  const expiresOn = new Date(Date.now() + 1e10).toISOString().slice(0, 10);
  assert.equal((await admin('PUT', '/microsoft', { tenant: TENANT, clientId: CLIENT_ID, secret: SECRET, expiresOn })).status, 204);
  await admin('PUT', '/apps/app1/senders', { senders: ['support@dvgroup.fr'] });
  const from = 'support@dvgroup.fr';
  await send('app1', { userId: 'ms', email: 'ms@exemple.fr', from, attachments: [pdf()] });
  assert.equal((await settled('ms')).email.status, 'sent');
  const mail = microsoft.mails.find((m) => m.to.includes('ms@exemple.fr'));
  assert.match(JSON.stringify(mail), new RegExp(pdf().content));
  const big = await send('app1', { userId: 'ms2', email: 'ms2@exemple.fr', from, attachments: [pdf(3e6)] });
  assert.match(String(big.body.message), /2 Mo, la limite par Microsoft 365/);
});
