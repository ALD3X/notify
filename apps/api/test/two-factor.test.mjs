// La double authentification des comptes locaux, et le changement de clé de chiffrement.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { codeOf, stepAt } from '../dist/admin/totp.js';
import { admin, as, cli, db, joinAs, PASSWORD, request, role, serviceAccount, services, start } from './service.mjs';

start(7);
const email = 'lea@exemple.fr';
let lea, secret, codes, boss;
/** Un code du téléphone, décalé pour qu'il n'ait pas déjà servi. */
const phone = (shift = 0) => codeOf(secret, stepAt(Date.now()) + shift);
const login = (password = PASSWORD) => request('POST', '/admin/login', { body: { email, password } });
const answer = (challenge, code) => request('POST', '/admin/login/code', { body: { challenge, code } });
const unused = () => db.query('UPDATE users SET totp_step = NULL');

test('activer la double authentification demande le mot de passe, puis un code', async () => {
  boss = await role('Direction', [], true);
  lea = await joinAs(email, boss);
  assert.equal((await lea('POST', '/account/two-factor/start', { current: 'mauvais' })).status, 400);
  const { body } = await lea('POST', '/account/two-factor/start', { current: PASSWORD });
  secret = body.secret;
  assert.match(body.uri, /^otpauth:\/\/totp\/Notifications%20DVGroup%3Alea%40exemple\.fr\?secret=[A-Z2-7]{32}&issuer=Notifications%20DVGroup$/);
  // Pas encore confirmée : elle ne protège rien, et n'enferme personne.
  assert.ok((await login()).body.token);
  assert.equal((await lea('POST', '/account/two-factor/confirm', { code: '000000' })).status, 400);
  const confirmed = await lea('POST', '/account/two-factor/confirm', { code: phone() });
  codes = confirmed.body.codes;
  assert.equal(codes.length, 8);
  assert.match(codes[0], /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  const { rows } = await db.query('SELECT totp_secret, recovery_codes FROM users WHERE email = $1', [email]);
  assert.ok(!rows[0].totp_secret.includes(secret) && !rows[0].recovery_codes.join().includes(codes[0].slice(0, 5)));
  const { rows: open } = await db.query('SELECT FROM sessions WHERE email = $1', [email]);
  assert.equal(open.length, 1, 'ses autres sessions sont fermées');
  assert.deepEqual((await lea('GET', '/session')).body.twoFactor, { on: true, codesLeft: 8, required: false, mustEnroll: false });
});

test('le mot de passe ne suffit plus, et un code ne sert qu’une fois', async () => {
  const { body } = await login();
  assert.equal(body.token, undefined);
  assert.ok(body.challenge);
  assert.equal((await answer('x', phone())).status, 404);
  assert.equal((await answer(body.challenge, phone())).status, 401, 'celui de l’activation');
  await unused();
  const code = phone();
  const [one, two] = await Promise.all([answer(body.challenge, code), answer(body.challenge, code)]);
  assert.equal([one, two].filter((r) => r.status === 200).length, 1, 'deux fois en même temps');
  const again = (await login()).body.challenge;
  assert.equal((await answer(again, code)).status, 401);
  assert.equal((await answer(again, ` ${codes[0].toLowerCase()} `)).status, 200, 'un code de secours');
  assert.equal((await answer((await login()).body.challenge, codes[0])).status, 401, 'déjà servi');
  assert.equal((await lea('GET', '/session')).body.twoFactor.codesLeft, 7);
});

test('les essais de code sont limités, même avec le bon mot de passe entre deux', async () => {
  await db.query("DELETE FROM login_attempts");
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await answer((await login()).body.challenge, '000000')).status);
  assert.deepEqual([...new Set(statuses)], [401, 429]);
  assert.equal(statuses.filter((s) => s === 401).length, 10);
  await unused();
  assert.equal((await answer((await login()).body.challenge, phone())).status, 429);
  await db.query('DELETE FROM login_attempts');
  await db.query("UPDATE login_challenges SET expires_at = now()");
});

test('changer de clé de chiffrement garde les secrets, sans rien redéposer', async () => {
  const saved = await admin('PUT', '/apps/app1/firebase', { json: JSON.stringify(serviceAccount('app1-prod')) });
  const read = async () => (await db.query('SELECT private_key FROM firebase_keys')).rows[0]?.private_key;
  if (saved.status >= 300) await db.query(`INSERT INTO firebase_keys VALUES ('app1', 'p', 'c', 'k', $1, 'x')`, [services.sso.box.seal('clé', 'app1')]);
  const before = await read();
  const old = process.env.ENCRYPTION_KEY;
  try {
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    assert.match(cli('rekey'), /Illisibles.*clé Firebase, double authentification/, 'sans l’ancienne, rien n’est perdu');
    assert.deepEqual(await read(), before);
    process.env.ENCRYPTION_KEY_OLD = old;
    await services.maintenance.rekey();
    assert.notDeepEqual(await read(), before);
    const { SecretBox } = await import('../dist/secret-box.js');
    const opened = SecretBox.fromEnv();
    delete process.env.ENCRYPTION_KEY_OLD;
    assert.ok(opened.isCurrent(await read(), 'app1'));
    assert.equal(SecretBox.fromEnv().open((await db.query('SELECT totp_secret FROM users WHERE email = $1', [email])).rows[0].totp_secret, `double authentification ${email}`), secret);
    assert.match(cli('rekey'), /Secrets rechiffrés : 0\. ENCRYPTION_KEY_OLD ne sert plus/);
  } finally {
    delete process.env.ENCRYPTION_KEY_OLD;
    process.env.ENCRYPTION_KEY = old;
  }
  const { rows } = (await admin('GET', '/alerts?state=open')).body;
  assert.equal(rows.find((a) => a.key === 'rekey').level, 'log');
  // Le service de ce test a gardé l'ancienne clé : seuls les codes de secours marchent.
  await unused();
  const { challenge } = (await login()).body;
  assert.match((await answer(challenge, phone())).body.message, /Utilisez un code de secours/);
  assert.equal((await answer(challenge, codes[1])).status, 200);
});

test('un administrateur l’impose : rien ne s’ouvre avant de l’avoir activée', async () => {
  const max = await joinAs('max@exemple.fr', boss);
  const zoe = await joinAs('zoe@exemple.fr', await role('Lecture', [{ app: null, read: true, write: false, delete: false }]));
  assert.equal((await max('GET', '/users')).status, 200);
  assert.equal((await zoe('PUT', '/two-factor', { policy: 'optional' })).status, 403);
  assert.equal((await lea('GET', '/two-factor')).body.enabled, 1);
  const { rows } = await db.query('SELECT token_hash FROM sessions');
  assert.ok(rows.length);
  assert.equal((await lea('PUT', '/two-factor', { policy: 'admins' })).status, 204);

  const refused = await max('GET', '/users');
  assert.deepEqual([refused.status, refused.body.code], [403, 'two-factor']);
  assert.equal((await max('GET', '/apps')).status, 403);
  assert.equal((await max('GET', '/session')).body.twoFactor.mustEnroll, true);
  assert.equal((await zoe('GET', '/apps')).status, 200, 'pas pour les autres');
  // Il vient de donner son mot de passe : il n'est pas redemandé.
  const started = await max('POST', '/account/two-factor/start', {});
  const code = codeOf(started.body.secret, stepAt(Date.now()));
  assert.equal((await max('POST', '/account/two-factor/confirm', { code })).status, 200);
  assert.equal((await max('GET', '/users')).status, 200);
  assert.equal((await max('POST', '/account/two-factor/remove', { code: 'x' })).status, 409);

  await lea('PUT', '/two-factor', { policy: 'everyone' });
  assert.equal((await zoe('GET', '/apps')).status, 403);
  await lea('PUT', '/two-factor', { policy: 'optional' });
  assert.equal((await zoe('GET', '/apps')).status, 200);
});

test('la retirer, ou la réinitialiser si le téléphone est perdu', async () => {
  assert.equal((await lea('POST', '/account/two-factor/remove', { code: 'faux' })).status, 400);
  const { body } = await lea('POST', '/account/two-factor/codes', { code: codes[2] });
  assert.equal(body.codes.length, 8);
  assert.equal((await lea('POST', '/account/two-factor/remove', { code: codes[3] })).status, 400, 'remplacés');
  assert.equal((await lea('POST', '/account/two-factor/remove', { code: body.codes[0] })).status, 204);
  assert.ok((await login()).body.token);

  const { body: invitation } = await lea('POST', '/users/max@exemple.fr/reset');
  const { body: opened } = await request('POST', '/admin/invitation/accept', {
    body: { token: invitation.token, password: PASSWORD },
  });
  assert.equal((await as(opened.token)('GET', '/session')).body.twoFactor.on, false);
  const actions = (await lea('GET', '/history')).body.rows.map(({ action }) => action);
  for (const action of ['two-factor.on', 'two-factor.off', 'two-factor.codes', 'two-factor.policy']) {
    assert.ok(actions.includes(action), action);
  }
});
