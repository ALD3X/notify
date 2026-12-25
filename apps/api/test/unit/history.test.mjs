import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ACTIONS } from '../../dist/admin/history-actions.js';

const here = import.meta.dirname;
const read = (path) => readFileSync(path, 'utf8');

test("chaque action de l'historique est notée quelque part, et le dashboard a une phrase pour elle", () => {
  // Celle d'un accès ouvert par un groupe se note pendant la connexion, dans sso/people.service.
  const controllers = globSync(join(here, '../../dist/admin/{*.controller,sso/people.service}.js')).map(read).join('\n');
  const phrases = read(join(here, '../../../web/lib/history.ts'));
  const missing = (source) => ACTIONS.filter((action) => !source.includes(`'${action}'`));
  assert.deepEqual(missing(controllers), []);
  assert.deepEqual(missing(phrases), []);
});
