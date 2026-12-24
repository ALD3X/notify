import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blanks, render } from '../../dist/render.js';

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
    render('<p>{{nom}}</p>', data, true),
    '<p>&lt;b&gt;&quot;L&#39;Oréal&quot; &amp; Co&lt;/b&gt;</p>',
  );
  assert.equal(render('{{nom}}', data), data.nom);
});

test("une valeur n'est jamais relue comme un modèle", () => {
  assert.equal(render('{{a}}', { a: '{{b}}', b: 'secret' }), '{{b}}');
  assert.equal(render('{{prix}}', { prix: '$& et $1' }), '$& et $1');
});
