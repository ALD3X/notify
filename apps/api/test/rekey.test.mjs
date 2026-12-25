// Le changement de clé de chiffrement.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { admin, cli, db, services, start } from './service.mjs';

start(7);

test('changer de clé de chiffrement garde les secrets, sans rien redéposer', async () => {
  await db.query(`INSERT INTO firebase_keys VALUES ('app1', 'p', 'c', 'k', $1, 'x')`, [
    services.secrets.box.seal('clé', 'app1'),
  ]);
  const read = async () => (await db.query('SELECT private_key FROM firebase_keys')).rows[0].private_key;
  const before = await read();
  const old = process.env.ENCRYPTION_KEY;
  try {
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    assert.match(cli('rekey'), /Illisibles.*clé Firebase/, 'sans l’ancienne, rien n’est perdu');
    assert.deepEqual(await read(), before);
    process.env.ENCRYPTION_KEY_OLD = old;
    await services.rekeying.rekey();
    assert.notDeepEqual(await read(), before);
    delete process.env.ENCRYPTION_KEY_OLD;
    const { SecretBox } = await import('../dist/secret-box.js');
    assert.equal(SecretBox.fromEnv().open(await read(), 'app1'), 'clé');
    assert.match(cli('rekey'), /Secrets rechiffrés : 0\. ENCRYPTION_KEY_OLD ne sert plus/);
  } finally {
    delete process.env.ENCRYPTION_KEY_OLD;
    process.env.ENCRYPTION_KEY = old;
  }
  const { rows } = (await admin('GET', '/alerts?state=open')).body;
  assert.equal(rows.find((a) => a.key === 'rekey').level, 'log');
});
