import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { parseServiceAccount } from '../../dist/service-account.js';

const file = {
  type: 'service_account',
  project_id: 'boutique-prod',
  private_key_id: 'abc123',
  client_email: 'firebase@boutique-prod.iam.gserviceaccount.com',
  private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }),
};
const parse = (content) =>
  parseServiceAccount(typeof content === 'string' ? content : JSON.stringify(content));

test('garde les seuls champs utiles du fichier Firebase', () => {
  assert.deepEqual(parse({ ...file, client_id: '1', token_uri: 'https://pirate.fr' }), {
    projectId: 'boutique-prod',
    clientEmail: file.client_email,
    privateKey: file.private_key,
    keyId: 'abc123',
  });
  assert.equal(parse({ ...file, private_key_id: undefined }).keyId, null);
});

test('explique ce qui ne va pas, sans jamais citer le contenu du fichier', () => {
  for (const [content, expected] of [
    ['-----BEGIN PRIVATE KEY-----\nMIG', /clé Apple \(\.p8\)/],
    ['{', /\.json valide/],
    ['null', /compte de service/],
    [{ project_info: {} }, /google-services\.json/],
    [{ ...file, type: 'authorized_user' }, /compte de service/],
    [{ ...file, client_email: undefined }, /compte de service/],
    [{ ...file, private_key: 'SECRET-abîmé' }, /abîmée/],
  ]) {
    assert.throws(
      () => parse(content),
      (e) => e.getStatus() === 400 && expected.test(e.message) && !/SECRET|MIG/.test(e.message),
      String(expected),
    );
  }
});
