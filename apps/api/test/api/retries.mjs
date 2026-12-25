import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { addDevice, db, keys, mailsTo, pushes, request, send, settled } from '../service.mjs';

test('patiente tant que SendGrid est injoignable', async (t) => {
  const url = process.env.SENDGRID_API_URL;
  t.after(() => (process.env.SENDGRID_API_URL = url));
  process.env.SENDGRID_API_URL = 'http://127.0.0.1:59999'; // rien n'écoute ici
  await send('app1', { userId: 'u12', email: 'u12@exemple.fr' });
  await sleep(500);
  const { rows } = await db.query(
    "SELECT status, error FROM notifications WHERE user_id = 'u12' AND channel = 'email'",
  );
  assert.deepEqual(rows, [
    { status: 'queued', error: 'SendGrid est injoignable (ECONNREFUSED)' },
  ]);
  process.env.SENDGRID_API_URL = url;
  assert.equal((await settled('u12')).email.status, 'sent');
});

test('une erreur définitive passe tout de suite en échec', async () => {
  await send('app1', { userId: 'u3', email: 'refuse@exemple.fr' });
  const { email, push } = await settled('u3');
  assert.equal(email.status, 'failed');
  assert.equal(email.error, 'SendGrid 403 : Unverified sender (from)');
  assert.equal(push.status, 'skipped');
  assert.equal(mailsTo('refuse@exemple.fr').length, 1);
});

test('le push ne réessaie que les appareils en échec et oublie ceux qui ont disparu', async () => {
  for (const fid of ['ok-u4', 'mort-u4', 'lent-u4']) await addDevice('app1', 'u4', fid);
  await send('app1', { userId: 'u4' });
  assert.equal((await settled('u4')).push.status, 'sent');
  const calls = pushes.filter((p) => p.ids.some((t) => t.endsWith('u4')));
  assert.deepEqual(calls.map((c) => c.ids.length), [3, 1]);
  assert.deepEqual(calls[1].ids, ['lent-u4']);
  const { rows } = await db.query("SELECT token FROM device_tokens WHERE user_id = 'u4'");
  assert.deepEqual(rows.map((r) => r.token).sort(), ['lent-u4', 'ok-u4']);
});

test("un push qui n'a servi aucun appareil n'est pas compté comme envoyé", async () => {
  await addDevice('app1', 'u5', 'lent-mort-u5');
  await addDevice('app1', 'u6', 'apns-u6');
  await send('app1', { userId: 'u5' });
  await send('app1', { userId: 'u6' });
  assert.equal((await settled('u5')).push.status, 'skipped');
  const { push } = await settled('u6');
  assert.equal(push.status, 'failed');
  assert.match(push.error, /clé APNs .* absente ou révoquée/);
});

test('une clé Firebase révoquée est signalée tout de suite, sans attendre les essais', async () => {
  await addDevice('app1', 'u9', 'revoque-u9');
  await send('app1', { userId: 'u9' });
  const { push } = await settled('u9');
  assert.equal(push.status, 'failed');
  assert.equal(push.error, 'compte de service Firebase révoqué ou supprimé');
});

test('accepte un FID ou un ancien token, chacun envoyé par son champ', async () => {
  const devices = (body) => request('POST', '/devices', { key: keys.app1, body });
  await devices({ userId: 'u8', fid: 'ok-fid-u8' });
  await devices({ userId: 'u8', token: 'ok-token-u8' });
  assert.equal((await devices({ userId: 'u8' })).status, 400);
  assert.equal((await devices({ userId: 'u8', fid: 'a', token: 'b' })).status, 400);
  await send('app1', { userId: 'u8' });
  await settled('u8');
  const { messages } = pushes.find((p) => p.ids.includes('ok-fid-u8'));
  assert.deepEqual(
    messages.map(({ fid, token }) => ({ fid, token })).sort((a) => (a.fid ? -1 : 1)),
    [
      { fid: 'ok-fid-u8', token: undefined },
      { fid: undefined, token: 'ok-token-u8' },
    ],
  );

  // À la déconnexion, l'appareil ne reçoit plus rien.
  await request('DELETE', '/devices', { key: keys.app1, body: { fid: 'ok-fid-u8' } });
  const { rows } = await db.query("SELECT token FROM device_tokens WHERE user_id = 'u8'");
  assert.deepEqual(rows, [{ token: 'ok-token-u8' }]);
});
