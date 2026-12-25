// La connexion au dashboard avec le compte de l'entreprise, chez un faux fournisseur.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, test } from 'node:test';
import { fakeProvider } from './provider.mjs';
import { admin, as, cli, db, joinAs, PASSWORD, request, role, services, start } from './service.mjs';

const provider = await fakeProvider();
start(13);
after(() => provider.close());

const redirectUri = 'http://localhost:3101/login/sso/callback';
const begin = async () => (await request('POST', '/admin/sso/start', { body: { redirectUri } })).body;
/** Où le fournisseur renvoie le navigateur. */
const visit = async (url) => (await fetch(url, { redirect: 'manual' })).headers.get('location');
const finish = (callback, flow) => request('POST', '/admin/sso/finish', { body: { callback, flow } });
/** Tout le parcours d'une personne, telle que le fournisseur la décrit. */
async function signIn(person) {
  provider.person = person;
  const { url, flow } = await begin();
  return finish(await visit(url), flow);
}
const lea = { sub: 'lea-1', email: 'Lea@dvgroup.fr' };
const code = ({ status, body }) => [status, body.code];
let support;

const settings = { issuer: provider.url, clientId: 'notify', secret: 'secret', name: 'DVGroup' };
/** Un essai complet, par un administrateur, avec ce compte chez le fournisseur. */
async function trial(person, call = admin) {
  provider.person = person;
  const started = await call('POST', '/sso/trial/start', { redirectUri });
  if (started.status !== 200) return started;
  const { url, flow } = started.body;
  return call('POST', '/sso/trial/finish', { callback: await visit(url), flow });
}
const mine = { sub: 'moi', email: 'moi@exemple.fr' };
const sso = async () => (await admin('GET', '/sso')).body;
const options = async () => (await request('GET', '/admin/login')).body;

const alert = async (state) =>
  (await admin('GET', `/alerts?state=${state}`)).body.rows.find((a) => a.key === 'sso');

test('des réglages faux sont refusés au dépôt, et rien ne change', async () => {
  assert.deepEqual(await options(), { sso: null, passwords: true });
  assert.equal((await request('POST', '/admin/sso/start', { body: { redirectUri } })).status, 404);
  assert.equal((await admin('POST', '/sso/trial/start', { redirectUri })).status, 409);
  for (const [change, expected] of [
    [{ issuer: 'http://127.0.0.1:1' }, /injoignable, ou son adresse est fausse/],
    [{ issuer: 'http://sso.exemple.fr' }, /commence par https/],
    [{ issuer: 'https://login.microsoftonline.com/common/v2.0' }, /l'annuaire de votre entreprise/],
    [{ secret: 'faux' }, /refuse cet identifiant ou ce secret.*invalid_client/],
    [{ secret: undefined }, /Collez le secret/],
    [{ expiresOn: '2020-01-01' }, /déjà passée/],
  ]) {
    const { status, body } = await admin('PUT', '/sso', { ...settings, ...change });
    assert.equal(status, 400, JSON.stringify(change));
    assert.match(String(body.message), expected);
  }
  const { live, draft } = await sso();
  assert.deepEqual([live, draft], [null, null]);
});

test("personne ne voit la connexion avant qu'un essai réussisse", async () => {
  assert.equal((await admin('PUT', '/sso', settings)).status, 204);
  const { draft, live, ...rest } = await sso();
  assert.equal(live, null);
  assert.deepEqual([draft.issuer, draft.clientId, draft.name], [provider.url, 'notify', 'DVGroup']);
  assert.deepEqual(rest, { canSave: true, me: { linked: false, password: true }, withoutPassword: 0, groups: [] });
  assert.ok(!JSON.stringify(draft).includes('secret'));
  const { rows } = await db.query('SELECT secret FROM sso');
  assert.ok(!rows[0].secret.includes('secret'), 'chiffré');
  assert.equal((await options()).sso, null);

  assert.deepEqual(code(await trial({ ...mine, email_verified: false })), [403, 'outside']);
  provider.secret = 'nouveau';
  assert.deepEqual(code(await trial(mine)), [403, 'secret']);
  provider.secret = 'secret';
  assert.equal(await alert('open'), undefined, 'un essai raté ne dérange personne');
  assert.equal((await options()).sso, null);

  // Le compte d'une autre personne prouve que la connexion marche, sans rien lui ouvrir.
  assert.deepEqual((await trial({ sub: 'x', email: 'x@dvgroup.fr' })).body, { mine: false });
  assert.deepEqual(await options(), { sso: 'DVGroup', passwords: true });
  assert.equal((await admin('PUT', '/sso/required', { required: true })).status, 409);
  assert.deepEqual((await trial(mine)).body, { mine: true });
  assert.equal((await sso()).me.linked, true);
});

test('seul un administrateur touche à ces réglages', async () => {
  const reader = await joinAs('lecteur@exemple.fr', await role('Lecteur', [{ app: null, read: true, write: true, delete: true }]));
  for (const [method, path, body] of [
    ['GET', '/sso'],
    ['PUT', '/sso', settings],
    ['DELETE', '/sso'],
    ['POST', '/sso/trial/start', { redirectUri }],
    ['PUT', '/sso/required', { required: false }],
  ]) {
    assert.equal((await reader(method, path, body)).status, 403, `${method} ${path}`);
  }
  await admin('DELETE', '/users/lecteur@exemple.fr');
});

test('si le fournisseur ne répond plus, une alerte le dit et le mot de passe marche toujours', async () => {
  // Une autre valeur chiffrée fait relire les réglages, comme sur un serveur qui démarre.
  const { rows } = await db.query("SELECT secret, issuer FROM sso WHERE state = 'live'");
  const resealed = services.secrets.box.seal('secret', 'compte entreprise');
  await db.query("UPDATE sso SET issuer = 'http://127.0.0.1:1', secret = $1", [resealed]);
  assert.deepEqual(code(await request('POST', '/admin/sso/start', { body: { redirectUri } })), [503, 'down']);
  assert.match((await alert('open')).detail, /injoignable ou mal réglé.*« Connexion »/);
  assert.equal((await request('POST', '/admin/login', { body: { email: 'moi@exemple.fr', password: 'x' } })).status, 401);
  await db.query('UPDATE sso SET issuer = $1, secret = $2', [rows[0].issuer, rows[0].secret]);
});

test('avoir un compte dans l’entreprise ne suffit pas, il faut avoir été invité', async () => {
  assert.deepEqual(code(await signIn(lea)), [403, 'unknown']);
  const { body: users } = await admin('GET', '/users');
  assert.deepEqual(users.map((u) => u.email), ['moi@exemple.fr']);
});

test('une personne invitée entre sans mot de passe, et son lien ne sert plus', async () => {
  support = await role('Support', [{ app: 'app1', read: true, write: false, delete: false }]);
  const { body: invitation } = await admin('POST', '/users', { email: 'lea@dvgroup.fr', roles: [support] });
  const { status, body } = await signIn(lea);
  assert.deepEqual([status, body.maxAge], [200, 86_400]);
  const session = (await as(body.token)('GET', '/session')).body;
  assert.deepEqual(
    [session.email, session.admin, session.password, session.passwords, session.sso],
    ['lea@dvgroup.fr', false, false, true, 'DVGroup'],
  );
  assert.deepEqual((await as(body.token)('GET', '/apps')).body.map((a) => a.id), ['app1']);
  const { rows } = await db.query("SELECT expires_at - now() AS left FROM sessions WHERE email = 'lea@dvgroup.fr'");
  assert.ok(rows[0].left.hours <= 24 && !rows[0].left.days);

  const accept = { token: invitation.token, password: PASSWORD };
  assert.equal((await request('POST', '/admin/invitation/accept', { body: accept })).status, 404);
  const user = (await admin('GET', '/users')).body.find((u) => u.email === 'lea@dvgroup.fr');
  assert.deepEqual([user.active, user.sso, user.invitedUntil], [true, true, null]);
});

test("ensuite, c'est son identifiant qui compte, pas son adresse", async () => {
  // Mariée, elle a changé d'adresse dans l'entreprise. C'est toujours elle.
  assert.equal((await signIn({ ...lea, email: 'lea.martin@dvgroup.fr' })).status, 200);
  // Quelqu'un d'autre a repris l'ancienne.
  const other = { sub: 'lea-2', email: 'lea@dvgroup.fr' };
  assert.deepEqual(code(await signIn(other)), [403, 'taken']);
  // Un administrateur tranche.
  await admin('POST', '/users/lea@dvgroup.fr/reset');
  assert.equal((await signIn(other)).status, 200);
  assert.deepEqual(code(await signIn(lea)), [403, 'taken']);
});

test('un retour falsifié, rejoué ou venu d’un autre départ est refusé', async () => {
  provider.person = { ...lea, sub: 'lea-2' };
  const [one, two] = [await begin(), await begin()];
  assert.match(one.url, /code_challenge_method=S256/);
  const callback = await visit(one.url);
  assert.deepEqual(code(await finish(callback, two.flow)), [403, 'failed'], 'un autre navigateur');
  assert.deepEqual(code(await finish(`${callback}x`, one.flow)), [403, 'failed'], 'autre state');
  assert.equal((await finish(callback, one.flow)).status, 200);
  assert.deepEqual(code(await finish(callback, one.flow)), [403, 'failed'], 'une seconde fois');
  assert.deepEqual(code(await finish('x', two.flow)), [403, 'failed']);
  assert.deepEqual(
    code(await finish(`${redirectUri}?error=access_denied&state=${two.flow.state}`, two.flow)),
    [403, 'canceled'],
  );

  // Un jeton signé par un autre, périmé, ou destiné à une autre app
  const trusted = provider.signer;
  provider.signer = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.deepEqual(code(await signIn(provider.person)), [403, 'failed']);
  provider.signer = trusted;
  for (const claims of [{ exp: 1 }, { aud: 'autre' }, { nonce: 'autre' }, { iss: 'https://pirate.fr' }]) {
    provider.claims = claims;
    assert.deepEqual(code(await signIn(provider.person)), [403, 'failed'], JSON.stringify(claims));
  }
  provider.claims = {};
});

test("une clé expirée chez le fournisseur ouvre une alerte, qu'une connexion réussie ferme", async () => {
  assert.equal(await alert('open'), undefined, 'celle du début est fermée');
  provider.person = { ...lea, sub: 'lea-2' };
  provider.secret = 'nouveau';
  assert.deepEqual(code(await signIn(provider.person)), [503, 'down']);
  assert.match((await alert('open')).detail, /refuse le secret client.*invalid_client, clé expirée/);
  provider.secret = 'secret';
  assert.equal((await signIn(provider.person)).status, 200);
  assert.equal(await alert('open'), undefined);
  assert.equal((await alert('resolved')).resolvedBy, null);
});

test('une adresse que le fournisseur ne garantit pas est refusée', async () => {
  await admin('POST', '/users', { email: 'max@dvgroup.fr', roles: [support] });
  const max = { sub: 'max', email: 'max@dvgroup.fr' };
  assert.deepEqual(code(await signIn({ ...max, email_verified: false })), [403, 'outside']);
  assert.deepEqual(code(await signIn({ ...max, email: undefined })), [403, 'outside']);
  assert.equal((await signIn({ ...max, email_verified: true })).status, 200);
});

test("l'entreprise peut imposer son compte : plus aucun mot de passe n'ouvre", async () => {
  const { body: invitation } = await admin('POST', '/users', { email: 'zoe@dvgroup.fr', roles: [support] });
  assert.equal((await admin('PUT', '/sso/required', { required: true })).status, 204);
  try {
    assert.equal((await options()).passwords, false);
    const login = await request('POST', '/admin/login', { body: { email: 'moi@exemple.fr', password: 'x' } });
    assert.equal(login.status, 403);
    const accept = { token: invitation.token, password: PASSWORD };
    assert.equal((await request('POST', '/admin/invitation/accept', { body: accept })).status, 403);
    assert.equal((await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' })).status, 200);
    assert.equal((await admin('GET', '/session')).status, 200, 'une session ouverte le reste');

    // Changer d'inscription : il faut être sûr de pouvoir revenir avec.
    assert.equal((await admin('PUT', '/sso', { ...settings, secret: 'secret' })).status, 204);
    assert.deepEqual(code(await trial({ sub: 'x', email: 'x@dvgroup.fr' })), [403, 'other']);
    assert.ok((await sso()).draft, 'toujours en attente');
    assert.deepEqual((await trial(mine)).body, { mine: true });
    assert.equal((await options()).passwords, false, 'toujours imposé');
  } finally {
    assert.match(cli('allow-passwords'), /marchent de nouveau/);
  }
  assert.equal((await options()).passwords, true);
});

test('renouveler le secret garde les comptes reliés, changer de fournisseur les relie de nouveau', async () => {
  const linked = async () =>
    (await admin('GET', '/users')).body.filter((u) => u.sso).map((u) => u.email).sort();
  const before = await linked();
  assert.ok(before.length > 2);
  provider.secret = 'nouveau';
  await admin('PUT', '/sso', { ...settings, secret: 'nouveau' });
  assert.equal((await trial(mine)).status, 200);
  assert.deepEqual(await linked(), before);

  // La date seule : rien à essayer.
  const { secret: _, ...same } = settings;
  assert.equal((await admin('PUT', '/sso', { ...same, expiresOn: '2099-01-31' })).status, 204);
  const { live, draft } = await sso();
  assert.deepEqual([live.expiresOn, draft], ['2099-01-31', null]);

  // Le même annuaire, vu par une autre inscription : d'autres identifiants.
  const other = await fakeProvider({ clientId: 'autre' });
  after(() => other.close());
  await admin('PUT', '/sso', { ...settings, issuer: other.url, clientId: 'autre' });
  assert.equal((await options()).sso, 'DVGroup');
  other.person = { sub: 'moi-2', email: 'moi@exemple.fr' };
  const { url, flow } = (await admin('POST', '/sso/trial/start', { redirectUri })).body;
  assert.ok(url.startsWith(other.url));
  // Une connexion ordinaire passe toujours par l'ancien.
  assert.ok((await begin()).url.startsWith(provider.url));
  const { body } = await admin('POST', '/sso/trial/finish', { callback: await visit(url), flow });
  assert.deepEqual(body, { mine: true });
  assert.deepEqual(await linked(), ['moi@exemple.fr']);
  const lost = (await admin('GET', '/users')).body.find((u) => u.email === 'lea@dvgroup.fr');
  assert.equal(lost.active, true, 'déjà venue');
  other.person = { sub: 'lea-9', email: 'lea@dvgroup.fr' };
  const back = await begin();
  assert.equal((await finish(await visit(back.url), back.flow)).status, 200);

  await admin('PUT', '/sso', settings).then(({ status }) => assert.equal(status, 400)); // ancien secret
  await admin('PUT', '/sso', { ...settings, secret: 'nouveau' });
  assert.equal((await admin('DELETE', '/sso/draft')).status, 204);
  assert.equal((await sso()).draft, null);
  await admin('PUT', '/sso', { ...settings, secret: 'nouveau' });
  assert.equal((await trial(mine)).status, 200);
  await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' });
});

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
  assert.equal((await admin('PUT', '/users/eva@dvgroup.fr/roles', { roles: [support] })).status, 204);
  assert.deepEqual((await user(eva.email)).roles.sort(), [readers, support].sort());
  assert.equal((await signIn({ ...eva, groups: [] })).status, 200);
  assert.deepEqual((await user(eva.email)).roles, [support]);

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
