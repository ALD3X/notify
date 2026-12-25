import { after, before } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { getQueueToken } from '@nestjs/bullmq';
import { Redis } from 'ioredis';
import pg from 'pg';
import { createApps } from './apps.mjs';
import { fakeMessages } from './firebase.mjs';
import { fakeFetch, fakeKeyChecks, fakeTokens } from './google-calls.mjs';
import { signIn } from './people.mjs';
import { sendgrid } from './sendgrid.mjs';
import { SERVICES, settings } from './settings.mjs';
import { adminDb, app, db, dbName, setState } from './state.mjs';
import { world } from './world.mjs';

/** Ferme tout, et supprime la base de ce fichier. */
async function stop() {
  await app?.close();
  sendgrid.close();
  world.close();
  await db?.end();
  // Les connexions mettent un instant à se fermer. Les couper de force ferait échouer
  // les tests une fois terminés.
  for (let i = 0; ; i++) {
    try {
      await adminDb.query(`DROP DATABASE IF EXISTS ${dbName}`);
      break;
    } catch (e) {
      if (i === 100) throw e;
      await sleep(100);
    }
  }
  await adminDb.end();
}

/** Démarre le service avant les tests du fichier. redisDb : une base Redis à lui, de 1 à 15. */
export function start(redisDb) {
  before(async () => {
    await adminDb.query(`CREATE DATABASE ${dbName}`);
    const dbUrl = new URL(process.env.DATABASE_URL);
    dbUrl.pathname = dbName;
    const redisUrl = new URL(process.env.REDIS_URL);
    redisUrl.pathname = `/${redisDb}`;
    await new Promise((resolve) => sendgrid.listen(0, '127.0.0.1', resolve));
    await new Promise((resolve) => world.listen(0, '127.0.0.1', resolve));
    Object.assign(process.env, settings(dbUrl.href, redisUrl.href));
    const redis = new Redis(redisUrl.href);
    await redis.flushdb();
    redis.disconnect();

    fakeMessages();
    fakeKeyChecks();
    fakeTokens();
    fakeFetch();

    const { createApp } = await import('../../dist/create-app.js');
    const app = await createApp();
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const services = {};
    for (const [name, [path, type]] of Object.entries(SERVICES)) {
      services[name] = app.get((await import(`../../dist/${path}.js`))[type]);
    }
    for (const queue of ['email', 'push']) {
      // Le premier nouvel essai vient au bout de 5 s. Ici, d'une seconde.
      app.get(getQueueToken(queue)).defaultJobOptions.backoff.delay = 1_000;
    }
    services.delivery.gap = 0; // sinon, une minute entre deux messages à la même personne
    services.watcher.onModuleDestroy(); // les tests choisissent quand il passe
    setState({ app, base, services, db: new pg.Pool({ connectionString: dbUrl.href }) });

    await signIn();
    await createApps();
  });

  after(stop);
}
