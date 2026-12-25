import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { requestToken } from '../../dist/microsoft/token.js';
import { OBJECT_ID } from '../microsoft-registration.mjs';
import { fakeMicrosoft } from '../microsoft.mjs';
import { registration } from './microsoft-mail.mjs';

let microsoft;
before(async () => (microsoft = await fakeMicrosoft()));
after(() => microsoft.close());
beforeEach(() => {
  process.env.MICROSOFT_LOGIN_URL = microsoft.url;
  process.env.MICROSOFT_GRAPH_URL = microsoft.url;
});
afterEach(() => {
  delete process.env.MICROSOFT_LOGIN_URL;
  delete process.env.MICROSOFT_GRAPH_URL;
  microsoft.down = false;
  microsoft.roles = undefined;
});

test('échange le secret contre un jeton, et lit ce que le service peut faire', async () => {
  const limited = await requestToken(registration);
  assert.deepEqual(
    [limited.lifetime, limited.objectId, limited.everywhere],
    [3_600, OBJECT_ID, false],
  );
  const [asked] = microsoft.tokens;
  assert.deepEqual([asked.grant, asked.scope], ['client_credentials', `${microsoft.url}/.default`]);

  microsoft.roles = ['Mail.Send', 'User.Read.All'];
  assert.equal((await requestToken(registration)).everywhere, true, 'Mail.Send donné dans Entra');
});

test('un jeton illisible ne gêne pas les envois', async (t) => {
  const { fetch } = globalThis;
  t.after(() => (globalThis.fetch = fetch));
  globalThis.fetch = async () => Response.json({ access_token: 'opaque', expires_in: 60 });
  assert.deepEqual(await requestToken(registration), {
    value: 'opaque',
    lifetime: 60,
    objectId: null,
    everywhere: false,
  });
});

test('une clé refusée dit quoi corriger, et peut être réessayée', async () => {
  for (const [change, expected] of [
    [{ tenant: 'autre.fr' }, /refuse le service : cet annuaire n'existe pas\. Vérifiez l'ID de l'annuaire$/],
    [{ clientId: 'autre' }, /l'inscription n'existe pas dans cet annuaire/],
    [{ secret: 'faux' }, /le secret est faux\. Copiez la colonne « Valeur »/],
  ]) {
    await assert.rejects(requestToken({ ...registration, ...change }), (e) => {
      assert.match(e.message, expected);
      assert.deepEqual([e.failure, e.setting], ['busy', 'key']);
      return true;
    });
  }
});
