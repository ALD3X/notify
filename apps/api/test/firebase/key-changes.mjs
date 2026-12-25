import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDevice, admin, request, send, serviceAccount, settled } from '../service.mjs';
import { firebaseOf, lastPush, pushApp, saveKey } from './setup.mjs';

test('un mauvais fichier est refusé avec une explication, et la clé en place reste', async () => {
  const before = await firebaseOf('cles');
  const good = serviceAccount('cles-prod');
  for (const [file, expected] of [
    ['-----BEGIN PRIVATE KEY-----\nMIG', /clé Apple \(\.p8\)/],
    ['pas du json', /\.json valide/],
    ['null', /pas une clé de compte de service/],
    [{ project_info: { project_id: 'cles-prod' }, client: [] }, /google-services\.json/],
    [{ web: { client_id: 'x' } }, /pas une clé de compte de service/],
    [{ ...good, private_key: 'abîmée' }, /abîmée/],
    [{ ...good, filler: 'x'.repeat(20_000) }, /trop gros/],
    [serviceAccount('revoque-prod'), /Google refuse cette clé : compte .* révoqué/],
    [serviceAccount('eteint-prod'), /Google refuse cette clé : l'API .* désactivée/],
  ]) {
    const { status, body } = await saveKey('cles', file, { replaceProject: true });
    assert.equal(status, 400, String(expected));
    assert.match([body.message].flat().join(), expected);
  }
  assert.deepEqual(await firebaseOf('cles'), before);

  assert.equal((await saveKey('inconnue', good)).status, 404);
  const anonymous = await request('PUT', '/admin/apps/cles/firebase', { body: { json: '{}' } });
  assert.equal(anonymous.status, 401);
});

test('changer de projet Firebase se confirme, si des appareils en dépendent', async () => {
  const other = serviceAccount('autre-projet');
  const refused = await saveKey('cles', other);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /« autre-projet », pas de « cles-prod ».* 3 appareils/);
  assert.equal((await firebaseOf('cles')).project, 'cles-prod');

  assert.equal((await saveKey('cles', other, { replaceProject: true })).status, 200);
  assert.equal((await firebaseOf('cles')).project, 'autre-projet');

  await pushApp('neuve'); // aucun appareil : rien à perdre
  await saveKey('neuve', serviceAccount('un'));
  assert.equal((await saveKey('neuve', serviceAccount('deux'))).status, 200);
});

test('une clé déposée passe avant le fichier du serveur, qui reprend quand elle est retirée', async () => {
  const fromFile = await firebaseOf('app1');
  assert.deepEqual([fromFile.project, fromFile.addedBy, fromFile.addedAt], ['app1-prod', null, null]);

  // Google injoignable : la clé est gardée, sans être vérifiée.
  const { body } = await saveKey('app1', serviceAccount('coupure-prod'), { replaceProject: true });
  assert.deepEqual(body, { verified: false });
  await addDevice('app1', 'f1', 'ok-f1');
  await send('app1', { userId: 'f1' });
  await settled('f1');
  assert.equal(lastPush('f1').project, 'coupure-prod');

  assert.equal((await admin('DELETE', '/apps/app1/firebase')).status, 204);
  await addDevice('app1', 'f2', 'ok-f2');
  await send('app1', { userId: 'f2' });
  await settled('f2');
  assert.equal(lastPush('f2').project, 'app1-prod');
});
