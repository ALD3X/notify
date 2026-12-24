import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../../dist/create-app.js';
import { demo } from '../../dist/demo.js';
import { HealthController } from '../../dist/health.controller.js';

test('refuse de démarrer sans base ni Redis, en nommant la variable', async () => {
  delete process.env.DATABASE_URL;
  delete process.env.REDIS_URL;
  await assert.rejects(createApp(), /Variable manquante : DATABASE_URL/);
  process.env.DATABASE_URL = 'postgres://localhost/test';
  await assert.rejects(createApp(), /Variable manquante : REDIS_URL/);
});

test("n'ajoute jamais de données de test à un service qui envoie vraiment", async () => {
  const db = { query: () => assert.fail('la base ne doit pas être touchée') };
  for (const value of ['false', '', '1']) {
    process.env.DRY_RUN = value;
    await assert.rejects(demo(db), /DRY_RUN=true/);
  }
  delete process.env.DRY_RUN;
});

test('sort du trafic quand Postgres ne répond plus, sans être redémarré', async () => {
  const health = new HealthController({
    query: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  await assert.rejects(health.ready(), (e) => e.getStatus() === 503);
  assert.deepEqual(health.live(), { status: 'ok' });
  assert.deepEqual(await new HealthController({ query: async () => {} }).ready(), { status: 'ok' });
});
