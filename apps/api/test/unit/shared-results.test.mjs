import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SharedResults } from '../../dist/shared-results.js';

/** Un calcul qui dure `ms`, à l'horloge simulée. Renvoie son numéro. */
function computing(t, ms) {
  t.mock.timers.enable({ apis: ['Date'], now: 1 });
  const shared = new SharedResults();
  let runs = 0;
  const ask = (key = 'a') =>
    shared.get(key, async () => {
      t.mock.timers.tick(ms);
      return ++runs;
    });
  return { ask, wait: (seconds) => t.mock.timers.tick(seconds * 1_000) };
}

test('un calcul court est refait à chaque fois', async (t) => {
  const { ask } = computing(t, 100);
  assert.deepEqual([await ask(), await ask()], [1, 2]);
});

test('un calcul long sert dix fois sa durée, à qui demande la même chose', async (t) => {
  const { ask, wait } = computing(t, 2_000);
  assert.equal(await ask(), 1);
  wait(19);
  assert.deepEqual([await ask(), await ask('b')], [1, 2]);
  wait(2);
  assert.equal(await ask(), 3);
});

test("même un calcul très long ne sert pas plus d'une minute", async (t) => {
  const { ask, wait } = computing(t, 15_000);
  await ask();
  wait(59);
  assert.equal(await ask(), 1);
  wait(2);
  assert.equal(await ask(), 2);
});

test('deux demandes en même temps ne font qu’un calcul, et un échec ne se garde pas', async () => {
  const shared = new SharedResults();
  let runs = 0;
  const fail = async () => {
    runs++;
    throw new Error('panne');
  };
  const both = await Promise.allSettled([shared.get('a', fail), shared.get('a', fail)]);
  assert.deepEqual([runs, ...both.map((r) => r.status)], [1, 'rejected', 'rejected']);
  assert.equal(await shared.get('a', async () => 'réparé'), 'réparé');
});
