import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLink, renderLink } from '../../dist/link.js';
import { blanks, escapeHtml, render } from '../../dist/render.js';

test('remplace les variables, avec ou sans espaces et accents', () => {
  const data = { prénom: 'Léa', num: 42, zéro: 0 };
  assert.equal(render('{{prénom}} : {{ num }}, {{zéro}}', data), 'Léa : 42, 0');
});

test('une variable absente ou nulle laisse un vide', () => {
  assert.equal(render('[{{absente}}][{{nulle}}]', { nulle: null }), '[][]');
  // Sinon, {{constructor}} afficherait du code interne de JavaScript.
  assert.equal(render('[{{constructor}}][{{toString}}]', {}), '[][]');
});

test("signale les variables que l'app a oubliées, pas celles qu'elle laisse vides", () => {
  const data = { vide: '', nulle: null, num: 0 };
  assert.deepEqual(blanks('{{num}} {{ prénom }} {{vide}} {{nulle}} {{toString}}', data), [
    'prénom',
    'toString',
  ]);
  assert.deepEqual(blanks('Sans variable', {}), []);
});

test('échappe les valeurs dans le HTML, mais pas ailleurs', () => {
  const data = { nom: `<b>"L'Oréal" & Co</b>` };
  assert.equal(
    render('<p>{{nom}}</p>', data, escapeHtml),
    '<p>&lt;b&gt;&quot;L&#39;Oréal&quot; &amp; Co&lt;/b&gt;</p>',
  );
  assert.equal(render('{{nom}}', data), data.nom);
});

test("une valeur n'est jamais relue comme un modèle", () => {
  assert.equal(render('{{a}}', { a: '{{b}}', b: 'secret' }), '{{b}}');
  assert.equal(render('{{prix}}', { prix: '$& et $1' }), '$& et $1');
});

test("une valeur ne peut pas changer la page d'un lien", () => {
  assert.equal(renderLink('/commandes/{{num}}', { num: 42 }), '/commandes/42');
  assert.equal(renderLink('/commandes/{{num}}?a=1', { num: '../x?b=2#c' }), '/commandes/..%2Fx%3Fb%3D2%23c?a=1');
  assert.equal(renderLink('maboutique://commandes/{{num}}', { num: 'é 1' }), 'maboutique://commandes/%C3%A9%201');
  // Au début, la variable donne l'adresse entière.
  assert.equal(renderLink('{{url}}?de={{app}}', { url: 'https://a.fr/x', app: '&' }), 'https://a.fr/x?de=%26');
});

test('un lien dangereux ou incomplet ne part pas', () => {
  for (const url of [
    'javascript:alert(1)',
    ' java\nscript:alert(1)',
    'DATA:text/html,x',
    'file:///etc/passwd',
    '//autre.fr',
    '/\\autre.fr',
    'www.a.fr/x',
    '',
  ]) {
    assert.equal(renderLink('{{url}}', { url }), null, url);
  }
  assert.equal(renderLink('{{url}}', {}), null);
});

test('reconnaît un modèle de lien', () => {
  const good = ['/', '/a/{{b}}', 'https://{{pays}}.a.fr/', '{{url}}', ' {{ url }}/a', 'monapp://a'];
  const bad = ['commandes/{{b}}', 'www.a.fr', '//a.fr', 'javascript:{{b}}', 'https://'];
  assert.deepEqual(good.filter(isLink), good);
  assert.deepEqual(bad.filter(isLink), []);
});
