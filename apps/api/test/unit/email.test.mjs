import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compose } from '../../dist/email.js';
import { fillMarkup, toHtml, toText } from '../../dist/markup.js';
import { bare, email, same, style } from './email-samples.mjs';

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
