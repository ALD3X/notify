import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatSender, parseSender } from '../../dist/sender.js';

test("sépare le nom et l'adresse de l'expéditeur", () => {
  assert.deepEqual(parseSender('Ma Boutique <no-reply@boutique.fr>'), {
    email: 'no-reply@boutique.fr',
    name: 'Ma Boutique',
  });
  assert.deepEqual(parseSender(' no-reply@boutique.fr '), { email: 'no-reply@boutique.fr' });
  assert.deepEqual(parseSender('<no-reply@boutique.fr>'), { email: 'no-reply@boutique.fr' });
});

test("ce qui est enregistré se relit à l'identique", () => {
  for (const [name, email] of [
    ['Ma Boutique', 'a@boutique.fr'],
    ['', 'a@boutique.fr'],
    ['Faux <autre@pirate.fr>', 'a@boutique.fr'], // l'adresse reste la bonne
  ]) {
    const sender = parseSender(formatSender(name, email));
    assert.deepEqual([sender.name ?? '', sender.email], [name, email]);
  }
});

test('un nom sur plusieurs lignes tient sur une seule', () => {
  assert.equal(formatSender('  Ma\r\n Boutique ', 'a@b.fr'), 'Ma Boutique <a@b.fr>');
});
