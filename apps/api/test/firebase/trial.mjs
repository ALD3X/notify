import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, joinAs, on, role, serviceAccount } from '../service.mjs';
import { firebaseOf, pushApp, saveKey, setUp } from './setup.mjs';

test("l'assistant explique ce qui bloque chez Google", async () => {
  await pushApp('bloquee');
  for (const [project, expected] of [
    ['sans-droit', /pas le droit d'enregistrer/],
    ['sans-api', /Firebase Management est désactivée/],
    ['en-panne', /Google ne répond pas/],
    ['sans-reseau', /Google ne répond pas/],
    ['cle-morte', /Google refuse cette clé : compte .* révoqué/],
  ]) {
    await saveKey('bloquee', serviceAccount(project), { replaceProject: true });
    const { status, body } = await setUp('bloquee', 'apps', { web: true });
    assert.equal(status, 400, project);
    assert.match(body.message, expected);
    assert.equal(Boolean(body.link?.endsWith('project=sans-api')), project === 'sans-api');
  }
  assert.deepEqual((await firebaseOf('bloquee')).apps, []);
});

test("reprendre le projet Firebase d'une app demande de pouvoir la modifier", async () => {
  const key = JSON.stringify(serviceAccount('projet-prive'));
  await admin('PUT', '/apps/app2/firebase', { json: key, replaceProject: true });
  const permissions = [on('app1', 'write'), on('app2', 'read')];
  const call = await joinAs('curieux@exemple.fr', await role('App1 et un œil sur app2', permissions));

  const projects = (body) => body.otherProjects.map((p) => p.project);
  assert.ok(projects((await admin('GET', '/apps/app1')).body).includes('projet-prive'));
  assert.ok(!projects((await call('GET', '/apps/app1')).body).includes('projet-prive'));
  const { status, body } = await call('PUT', '/apps/app1/firebase', { from: 'app2' });
  assert.equal(status, 403);
  assert.match(body.message, /app2/);
  await admin('DELETE', '/apps/app2/firebase');
});
