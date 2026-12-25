import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { Logger } from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';
import { devices, fail, setup } from './push-job.mjs';

Logger.overrideLogger(false);
afterEach(() => delete process.env.DRY_RUN);

test("avec DRY_RUN, rien n'est envoyé", async () => {
  process.env.DRY_RUN = 'true';
  const { marks, batches, run } = setup({ phones: devices('a') });
  await run();
  assert.deepEqual([batches, marks], [[], [['n1', 'sent', 1]]]);
});

test('découpe en lots de 500 appareils, la limite de Firebase', async () => {
  const phones = devices(...Array.from({ length: 1_001 }, (_, i) => `a${i}`));
  const { marks, batches, run } = setup({ phones });
  await run();
  assert.deepEqual(batches.map((b) => b.length), [500, 500, 1]);
  assert.equal(new Set(batches.flat()).size, 1_001);
  assert.deepEqual(marks, [['n1', 'sent', 1]]);
});

test("sans appareil, ou si l'app est désinstallée partout, le message est ignoré", async () => {
  const none = setup({ phones: [] });
  await none.run();
  assert.deepEqual(none.marks, [['n1', 'skipped', 1, 'Aucun appareil enregistré']]);

  const gone = setup({
    phones: devices('a', 'b'),
    answer: () => fail('installation-id-not-registered'),
  });
  await gone.run();
  assert.deepEqual(gone.removed, ['a', 'b']);
  assert.deepEqual(gone.marks, [['n1', 'skipped', 1, "L'app a été désinstallée"]]);
});

test('ne réessaie que les appareils en échec', async () => {
  const answer = (id) => (id === 'lent' ? fail('internal-error') : { success: true });
  const { job, marks, run } = setup({ phones: devices('ok', 'lent'), answer });
  await assert.rejects(run(), /internal-error/);
  assert.deepEqual(job.data, { id: 'n1', devices: devices('lent'), delivered: 1 });
  assert.deepEqual(marks, []);
});

test('au dernier essai, un seul appareil servi suffit pour compter comme envoyé', async () => {
  const last = { phones: [], attempt: 10, answer: () => fail('internal-error') };
  const partial = setup({ ...last, data: { devices: devices('lent'), delivered: 1 } });
  await partial.run();
  assert.deepEqual(partial.marks, [['n1', 'sent', 10]]);

  const nothing = setup({ ...last, data: { devices: devices('lent'), delivered: 0 } });
  await assert.rejects(nothing.run(), /internal-error/);
  assert.deepEqual(nothing.marks, []);
});

test('une erreur définitive ne se réessaie pas', async () => {
  const { run } = setup({ phones: devices('a'), answer: () => fail('third-party-auth-error') });
  await assert.rejects(run(), (e) => e instanceof UnrecoverableError && /clé APNs/.test(e.message));
});

test("un réglage refusé alerte, même si d'autres appareils sont servis", async () => {
  const answer = (id) => (id === 'iphone' ? fail('third-party-auth-error') : { success: true });
  const partial = setup({ phones: devices('android', 'iphone'), answer });
  await partial.run();
  assert.deepEqual(partial.marks, [['n1', 'sent', 1]]);
  assert.deepEqual(
    partial.alerts.map(({ app, key, level }) => ({ app, key, level })),
    [{ app: 'boutique', key: 'refused:apns', level: 'error' }],
  );

  const wrong = setup({ phones: devices('a'), answer: () => fail('mismatched-credential') });
  await assert.rejects(wrong.run());
  assert.equal(wrong.alerts[0].key, 'refused:push');

  // Un appareil disparu ou une panne passagère n'a rien d'un réglage à corriger.
  const usual = (id) => fail(id === 'mort' ? 'installation-id-not-registered' : 'internal-error');
  const nothing = setup({ phones: devices('mort', 'lent'), answer: usual });
  await assert.rejects(nothing.run());
  assert.deepEqual(nothing.alerts, []);
});
