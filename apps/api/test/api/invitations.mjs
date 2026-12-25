import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, as, db, joinAs, on, PASSWORD, request, role, statuses } from '../service.mjs';

test("l'invitation sert une fois, et personne d'autre ne connaît le mot de passe", async () => {
  const email = 'nouveau@exemple.fr';
  const reader = await role('Pour les invités', [on('app1', 'read')]);
  const noRole = await admin('POST', '/users', { email, roles: [] });
  assert.deepEqual([noRole.status, noRole.body.message], [400, ['Choisissez au moins un rôle.']]);

  const invited = await admin('POST', '/users', { email: ' Nouveau@Exemple.fr ', roles: [reader] });
  assert.equal(invited.status, 201);
  const { token } = invited.body;
  const { rows } = await db.query('SELECT * FROM invitations WHERE email = $1', [email]);
  assert.ok(!JSON.stringify(rows).includes(token), 'le lien ne doit pas être lisible en base');
  assert.equal((await admin('POST', '/users', { email, roles: [reader] })).status, 409);
  const listed = async () => (await admin('GET', '/users')).body.find((u) => u.email === email);
  assert.partialDeepStrictEqual(await listed(), { active: false, roles: [reader], lastLoginAt: null });

  const accept = (password, link = token) =>
    request('POST', '/admin/invitation/accept', { body: { token: link, password } });
  const whose = (link) => request('POST', '/admin/invitation', { body: { token: link } });
  assert.deepEqual((await whose(token)).body, { email });
  const short = await accept('trop court');
  assert.deepEqual(
    [short.status, short.body.message],
    [400, ['Choisissez un mot de passe de 12 caractères au moins.']],
  );
  // Tant que le mot de passe n'est pas choisi, aucun ne marche.
  const login = (password) => request('POST', '/admin/login', { body: { email, password } });
  assert.equal((await login('')).status, 401);

  // Deux clics au même instant : un seul des deux choisit le mot de passe.
  const both = await Promise.all([accept(PASSWORD), accept('un autre mot de passe')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 404]);
  assert.equal((await whose(token)).status, 404);
  assert.equal((await listed()).active, true);
  assert.equal((await listed()).invitedUntil, null);
  assert.ok((await listed()).lastLoginAt);

  const late = await admin('POST', '/users', { email: 'retard@exemple.fr', roles: [reader] });
  await db.query("UPDATE invitations SET expires_at = now() - interval '1 second'");
  assert.deepEqual(
    [(await whose(late.body.token)).status, (await accept(PASSWORD, late.body.token)).status],
    [404, 404],
  );
});

test("un nouveau lien coupe l'ancien mot de passe et les sessions ouvertes", async () => {
  const email = 'oubli@exemple.fr';
  const call = await joinAs(email, await role('Oubli', [on('app1', 'read')]));
  assert.equal((await call('GET', '/apps')).status, 200);
  const { body } = await admin('POST', `/users/${email}/reset`);
  assert.equal((await call('GET', '/apps')).status, 401);
  const login = (password) => request('POST', '/admin/login', { body: { email, password } });
  assert.equal((await login(PASSWORD)).status, 401);

  const password = 'encore un autre mot de passe';
  await request('POST', '/admin/invitation/accept', { body: { token: body.token, password } });
  assert.equal((await login(password)).status, 200);
  assert.equal((await admin('POST', '/users/inconnu@exemple.fr/reset')).status, 404);
  assert.equal((await admin('POST', '/users/moi@exemple.fr/reset')).status, 409);
});

test('changer son mot de passe déconnecte les autres appareils, pas celui-ci', async () => {
  const email = 'mobile@exemple.fr';
  const here = await joinAs(email, await role('Mobile', [on('app1', 'read')]));
  const login = (password) => request('POST', '/admin/login', { body: { email, password } });
  const there = as((await login(PASSWORD)).body.token);

  const change = (current, password) => here('PUT', '/account/password', { current, password });
  const wrong = await change('pas le bon', 'le nouveau mot de passe');
  assert.deepEqual([wrong.status, wrong.body.message], [400, "Le mot de passe actuel n'est pas le bon."]);
  assert.equal((await there('GET', '/session')).status, 200);
  assert.equal((await change(PASSWORD, 'court')).status, 400);
  assert.equal((await change(PASSWORD, 'le nouveau mot de passe')).status, 204);
  assert.deepEqual(await statuses(here('GET', '/session'), there('GET', '/session')), [200, 401]);
  assert.deepEqual(
    await statuses(login(PASSWORD), login('le nouveau mot de passe')),
    [401, 200],
  );
});
