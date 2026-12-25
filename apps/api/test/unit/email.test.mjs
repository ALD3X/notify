import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readableOn } from '../../dist/email-page.js';
import { compose } from '../../dist/email.js';
import { fill, missing } from '../../dist/fill.js';
import { readImage } from '../../dist/image.js';
import { absoluteLink } from '../../dist/link.js';
import { fillMarkup, toHtml, toText } from '../../dist/markup.js';

const style = {
  name: 'Ma Boutique',
  color: '#3ea2f7',
  footer: '',
  siteUrl: 'https://boutique.fr',
  logo: null,
};
const email = { title: 'Bonjour', body: '', format: 'text', button: null, link: null };
const same = (href) => href;
/** Sans les styles, pour lire la structure. */
const bare = (source) => toHtml(source, same).replace(/ style="[^"]*"/g, '').replace(/\n/g, '');

test('le texte simple connaît le gras, les liens, les listes et les titres', () => {
  assert.equal(
    bare('# Merci !\nVoici **votre commande** :\n- un _livre_\n- un [colis](https://a.fr/x)\n\nÀ bientôt,\nl’équipe'),
    '<h2>Merci !</h2><p>Voici <strong>votre commande</strong> :</p>' +
      '<ul><li>un _livre_</li><li>un <a href="https://a.fr/x">colis</a></li></ul>' +
      '<p>À bientôt,<br>l’équipe</p>',
  );
  assert.equal(
    toText('# Merci\n**Votre** [colis](https://a.fr/x) :\n- a\n- b\n\n[https://a.fr](https://a.fr)', same),
    'Merci\n\nVotre colis (https://a.fr/x) :\n\n- a\n- b\n\nhttps://a.fr',
  );
});

test("ce qui ressemble à de la mise en forme sans en être s'affiche tel quel", () => {
  assert.equal(bare('5 * 3 = 15 ** et #1, [ici], (là), -10 %'), '<p>5 * 3 = 15 ** et #1, [ici], (là), -10 %</p>');
  assert.equal(bare('<b>1 & 2</b>'), '<p>&lt;b&gt;1 &amp; 2&lt;/b&gt;</p>');
  assert.equal(bare(' \n\n '), '');
  const start = performance.now();
  toHtml('['.repeat(200_000), same);
  toHtml('**a'.repeat(60_000), same);
  assert.ok(performance.now() - start < 3_000, 'un texte tordu ne bloque pas le service');
});

test("une valeur ne peut rien mettre en forme, ni ajouter de lien", () => {
  const nom = '**A** [clic](https://pirate.fr)\n- b\n# c \\ <i>';
  const filled = fillMarkup('Bonjour {{nom}}', { nom });
  assert.equal(bare(filled), '<p>Bonjour **A** [clic](https://pirate.fr)<br>- b<br># c \\ &lt;i&gt;</p>');
  assert.equal(toText(filled, same), `Bonjour ${nom}`);
});

test("une valeur va dans l'adresse d'un lien, encodée", () => {
  const link = (template, data) => bare(fillMarkup(template, data));
  assert.equal(
    link('[Suivre {{nom}}](https://a.fr/{{ num }}?x=1)', { nom: '[x]', num: 'a)b/c' }),
    '<p><a href="https://a.fr/a%29b%2Fc?x=1">Suivre [x]</a></p>',
  );
  assert.equal(link('[Voir]({{url}})', { url: 'https://a.fr/(x)' }), '<p><a href="https://a.fr/%28x%29">Voir</a></p>');
  assert.equal(link('[Voir]({{url}})', { url: 'javascript:alert(1)' }), '<p>Voir</p>');
});

test("l'habillage entoure un texte simple, pas du HTML", () => {
  const { html, text } = compose(
    { ...email, body: 'Votre [colis](/colis/1) part.', button: 'Suivre "mon" colis', link: '/colis/1?a=1&b=2' },
    { ...style, footer: 'DVGroup, [nous écrire](mailto:aide@boutique.fr)' },
  );
  assert.equal(
    text,
    'Votre colis (https://boutique.fr/colis/1) part.\n\n' +
      'Suivre "mon" colis : https://boutique.fr/colis/1?a=1&b=2\n\n' +
      '--\nDVGroup, nous écrire (mailto:aide@boutique.fr)',
  );
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<strong[^>]*>Ma Boutique<\/strong>/);
  assert.match(html, /border-top:4px solid #3ea2f7/);
  assert.match(html, /<a href="https:\/\/boutique\.fr\/colis\/1\?a=1&amp;b=2"[^>]*>Suivre &quot;mon&quot; colis<\/a>/);

  const raw = compose({ ...email, format: 'html', body: '<h1>Bonjour</h1><p>Voir <a href="https://a.fr">ici</a></p>' }, style);
  assert.equal(raw.html, '<h1>Bonjour</h1><p>Voir <a href="https://a.fr">ici</a></p>');
  assert.match(raw.text, /Bonjour\n+Voir ici \[https:\/\/a\.fr\]/i);
});

test("un message facultatif dit comment le refuser", () => {
  const manage = 'https://notif.exemple.fr/preferences/x&y';
  const simple = compose({ ...email, body: 'Promo' }, { ...style, footer: 'DVGroup' }, manage);
  assert.equal(simple.text, `Promo\n\n--\nDVGroup\n\nSe désinscrire ou choisir ses notifications : ${manage}`);
  assert.match(simple.html, /<a href="https:\/\/notif\.exemple\.fr\/preferences\/x&amp;y"/);
  const raw = (body) => compose({ ...email, format: 'html', body }, style, manage).html;
  assert.match(raw('<html><body><p>Promo</p></body></html>'), /^<html><body><p>Promo<\/p><p style=.*<\/a><\/p><\/body><\/html>$/);
  assert.match(raw('<p>Promo</p>'), /^<p>Promo<\/p><p style=.*<\/a><\/p>$/);
});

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
