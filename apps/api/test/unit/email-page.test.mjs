import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readableOn } from '../../dist/email-page.js';
import { compose } from '../../dist/email.js';
import { fill, missing } from '../../dist/fill.js';
import { readImage } from '../../dist/image.js';
import { absoluteLink } from '../../dist/link.js';
import { email, style } from './email-samples.mjs';

test("sans adresse de site, un lien relatif n'est pas affiché", () => {
  const content = { ...email, body: 'Votre [colis](/colis/1) part.', button: 'Suivre', link: '/colis/1' };
  const { html, text } = compose(content, { ...style, siteUrl: null });
  assert.equal(text, 'Votre colis part.');
  assert.doesNotMatch(html, /href|Suivre/);
  assert.equal(absoluteLink('//pirate.fr', 'https://boutique.fr'), null);
  assert.equal(absoluteLink('/a', 'https://boutique.fr'), 'https://boutique.fr/a');
});

test('le logo garde ses proportions, dans un cadre raisonnable', () => {
  const size = (logo) => compose(email, { ...style, logo }).html.match(/width="(\d+)" height="(\d+)" style="display/);
  assert.deepEqual(size({ width: 800, height: 120 }).slice(1), ['200', '30']);
  assert.deepEqual(size({ width: 512, height: 512 }).slice(1), ['60', '60']);
  assert.deepEqual(size({ width: 40, height: 20 }).slice(1), ['40', '20']);
});

test('le texte du bouton reste lisible, quelle que soit sa couleur', () => {
  assert.equal(readableOn('#17223e'), '#ffffff');
  assert.equal(readableOn('#aa272b'), '#ffffff');
  assert.equal(readableOn('#3ea2f7'), '#17223e');
  assert.equal(readableOn('#ffffff'), '#17223e');
});

test('lit la taille des PNG et des JPEG, et rien d’autre', () => {
  const png = Buffer.alloc(24);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(png);
  png.writeUInt32BE(640, 16);
  png.writeUInt32BE(480, 20);
  assert.deepEqual(readImage(png), { type: 'image/png', width: 640, height: 480 });
  // En-tête JFIF, une table, puis le bloc SOF2 d'une image progressive.
  const jpeg = Buffer.from('ffd8ffe000040000ffc400040000ffffc2000b0800780140030100', 'hex');
  assert.deepEqual(readImage(jpeg), { type: 'image/jpeg', width: 320, height: 120 });
  for (const file of ['', '<svg/>', 'GIF89a000000000', 'ffd8ffe0ffff', '89504e470d0a1a0a']) {
    assert.equal(readImage(Buffer.from(file, /^[0-9a-f]+$/.test(file) ? 'hex' : 'utf8')), null, file);
  }
});

test('un message se remplit selon son canal', () => {
  const data = { nom: '**Léa** <3', num: 4 };
  const template = { channel: 'email', title: 'Pour {{nom}}\n !', body: '{{nom}}', format: 'html', button: null, link: null };
  assert.deepEqual(fill(template, data), {
    title: 'Pour **Léa** <3 !',
    body: '**Léa** &lt;3',
    format: 'html',
    button: null,
    link: null,
  });
  assert.equal(fill({ ...template, channel: 'push' }, data).body, '**Léa** <3');
  const text = fill({ ...template, format: 'text', button: 'Voir {{num}}', link: '/{{num}}' }, data);
  assert.deepEqual([text.body, text.button, text.link], ['\\*\\*Léa\\*\\* <3', 'Voir 4', '/4']);
  assert.deepEqual(missing({ ...template, button: '{{a}}', link: '{{b}}' }, data), [
    '« a »',
    '« b »',
    'une adresse valable pour le lien',
  ]);
});
