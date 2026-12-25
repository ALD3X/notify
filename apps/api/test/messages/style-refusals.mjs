import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, joinAs, mailsTo, on, role, settled, statuses } from '../service.mjs';
import { dress, mail, STYLE, TEXT, write } from './setup.mjs';

test("un habillage impossible est refusé, et un lecteur n'y touche pas", async () => {
  const refused = async (style) => {
    const { status, body } = await dress(style);
    assert.equal(status, 400);
    return body.message;
  };
  assert.match(await refused({ logo: Buffer.from('<svg/>').toString('base64') }), /PNG ou JPEG/);
  assert.match(await refused({ logo: Buffer.alloc(100_001).toString('base64') }), /100 Ko au plus/);
  assert.match(String(await refused({ color: 'rouge' })), /comme #3ea2f7/);
  assert.match(String(await refused({ siteUrl: 'https://boutique.fr/fr' })), /s'arrête avant/);
  assert.match(String(await refused({ siteUrl: 'boutique.fr' })), /s'arrête avant/);
  assert.match(String(await refused({ replyTo: 'aide' })), /adresse de réponse/);
  assert.equal((await admin('PUT', '/apps/inconnue/style', STYLE)).status, 404);

  const reader = await joinAs('lecteur-style@exemple.fr', await role('Lecteur du style', [on('app1', 'read')]));
  assert.deepEqual(
    await statuses(
      reader('PUT', '/apps/app1/style', STYLE),
      reader('POST', '/apps/app1/preview', { email: TEXT }),
      reader('POST', '/apps/app2/preview', { email: TEXT }),
    ),
    [403, 200, 403],
  );
});

test("un email en HTML part tel quel, avec une version texte", async () => {
  await write('brut', { email: { title: 'Brut', body: '<h1>Bonjour</h1><p>{{nom}}</p>' } });
  await mail('brut', { event: 'brut', data: { nom: '<Léa>' } });
  await settled('brut');
  const [sent] = mailsTo('brut@exemple.fr');
  assert.equal(sent.content[1].value, '<h1>Bonjour</h1><p>&lt;Léa&gt;</p>');
  assert.match(sent.content[0].value, /^BONJOUR\n+<Léa>$/);
});
