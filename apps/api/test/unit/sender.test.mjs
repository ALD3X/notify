import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allows, formatSender, parseSender } from '../../dist/sender.js';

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

test("n'ouvre à une app que ses adresses et ses domaines", () => {
  const senders = ['support@boutique.fr', '@dvgroup.fr'];
  for (const address of ['support@boutique.fr', 'lea@dvgroup.fr']) {
    assert.equal(allows(senders, address), true, address);
  }
  for (const address of [
    'lea@boutique.fr',
    'un-support@boutique.fr',
    'lea@paris.dvgroup.fr', // un sous-domaine s'ouvre à part
    'lea@faux-dvgroup.fr',
    'lea@dvgroup.fr.pirate.com',
  ]) {
    assert.equal(allows(senders, address), false, address);
  }
  assert.equal(allows([], 'lea@dvgroup.fr'), false);
});
