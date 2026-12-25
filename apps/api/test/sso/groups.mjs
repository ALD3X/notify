import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, as, db, role, services } from '../service.mjs';
import { code, options, settings, signIn, sso, shared } from './setup.mjs';

test('prévient avant que le secret expire', async () => {
  const day = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  for (const [days, level] of [[60], [29, 'warn'], [-1, 'error']]) {
    await db.query('UPDATE sso SET expires_on = $1', [day(days)]);
    await services.watcher.check();
    const { rows } = (await admin('GET', '/alerts?state=open')).body;
    assert.equal(rows.find((a) => a.key === 'sso-key')?.level, level, `dans ${days} jours`);
  }
  const { secret: _, ...same } = settings;
  await admin('PUT', '/sso', { ...same, expiresOn: '2099-01-31' });
  assert.ok(!(await admin('GET', '/alerts?state=open')).body.rows.some((a) => a.key === 'sso-key'));
});

test("un accès retiré l'est aussi pour le compte de l'entreprise", async () => {
  const { body } = await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' });
  await admin('DELETE', '/users/zoe@dvgroup.fr');
  assert.equal((await as(body.token)('GET', '/session')).status, 401);
  assert.deepEqual(code(await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' })), [403, 'unknown']);
});

test('un groupe de l’entreprise donne un rôle, et le reprend', async () => {
  const readers = await role('Lecture par groupe', [{ app: 'app1', read: true, write: false, delete: false }]);
  const groups = [{ group: 'g-support', name: 'Équipe support', role: readers }];
  const eva = { sub: 'eva', email: 'eva@dvgroup.fr' };
  assert.deepEqual(code(await signIn({ ...eva, groups: ['g-support'] })), [403, 'unknown']);
  assert.equal((await admin('PUT', '/sso/groups', { groups })).status, 204);
  assert.deepEqual((await sso()).groups, groups);
  assert.equal((await admin('PUT', '/sso/groups', { groups: [...groups, ...groups] })).status, 400);

  // Sans invitation, mais seulement avec le bon groupe et un compte de l'entreprise
  assert.deepEqual(code(await signIn({ ...eva, groups: ['autre'] })), [403, 'unknown']);
  assert.deepEqual(code(await signIn({ ...eva, email_verified: false, groups: ['g-support'] })), [403, 'outside']);
  const { body } = await signIn({ ...eva, groups: ['autre', 'g-support'] });
  assert.deepEqual((await as(body.token)('GET', '/apps')).body.map((a) => a.id), ['app1']);
  const user = async (email) => (await admin('GET', '/users')).body.find((u) => u.email === email);
  assert.deepEqual((await user(eva.email)).groupRoles, [readers]);

  // Un rôle donné à la main reste, celui du groupe ne s'enlève pas d'ici.
  assert.equal((await admin('PUT', '/users/eva@dvgroup.fr/roles', { roles: [shared.support] })).status, 204);
  assert.deepEqual((await user(eva.email)).roles.sort(), [readers, shared.support].sort());
  assert.equal((await signIn({ ...eva, groups: [] })).status, 200);
  assert.deepEqual((await user(eva.email)).roles, [shared.support]);

  // Trop de groupes pour être envoyés : rien ne change, et une alerte le dit.
  assert.equal((await signIn({ ...eva, groups: ['g-support'] })).status, 200);
  assert.equal((await signIn({ ...eva, _claim_names: { groups: 'src1' } })).status, 200);
  assert.equal((await user(eva.email)).roles.length, 2);
  const { rows } = (await admin('GET', '/alerts?state=open')).body;
  assert.ok(rows.some((a) => a.key === 'sso-groups') && !JSON.stringify(rows).includes('eva@'));

  // Sans aucun rôle, qui était venue par un groupe n'a plus d'accès, et sa session se ferme.
  await admin('PUT', '/users/eva@dvgroup.fr/roles', { roles: [] });
  const last = await signIn({ ...eva, groups: ['g-support'] });
  assert.deepEqual(code(await signIn({ ...eva, groups: [] })), [403, 'unknown']);
  assert.equal((await as(last.body.token)('GET', '/session')).status, 401);
  assert.equal(await user(eva.email), undefined);
  // Une personne invitée garde son accès, même sans rôle.
  await admin('PUT', '/sso/groups', { groups: [] });
});

test("retirer ce compte rend la page de connexion aux mots de passe, sauf à qui n'en a pas", async () => {
  const boss = await role('Direction', [], true);
  await admin('POST', '/users', { email: 'ana@dvgroup.fr', roles: [boss] });
  const { body } = await signIn({ sub: 'ana', email: 'ana@dvgroup.fr' });
  const refused = await as(body.token)('DELETE', '/sso');
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /pas de mot de passe/);
  assert.equal((await sso()).withoutPassword >= 1, true);
  assert.equal((await admin('DELETE', '/sso')).status, 204);
  assert.deepEqual(await options(), { sso: null, passwords: true });
  const { rows } = (await admin('GET', '/history')).body;
  const actions = rows.map(({ action }) => action);
  for (const action of ['sso.save', 'sso.open', 'sso.discard', 'sso.required', 'sso.remove', 'sso.groups', 'user.group']) {
    assert.ok(actions.includes(action), action);
  }
  assert.ok(!JSON.stringify(rows).includes('nouveau'));
});
