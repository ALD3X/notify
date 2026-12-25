import { expect, test } from 'vitest';
import { notifySnippet } from '@/lib/snippet';
import { findVariables } from '@/lib/variables';

test("trouve chaque variable une seule fois, dans l'ordre", () => {
  expect(findVariables('Colis {{numéro}}', '<p>{{ prenom }}, {{numéro}}</p>')).toEqual([
    'numéro',
    'prenom',
  ]);
  expect(findVariables('{numero} {{}} {{deux mots}}')).toEqual([]);
});

test("le code à coller n'a que les champs utiles", () => {
  expect(notifySnippet('order.shipped', true, ['numero', 'prenom'])).toBe(
    [
      'await notify({',
      '  userId: user.id,',
      '  email: user.email,',
      "  event: 'order.shipped',",
      '  idempotencyKey: `order.shipped:${id}`,',
      '  data: { numero, prenom },',
      '});',
    ].join('\n'),
  );
  const push = notifySnippet('ping', false, []);
  expect(push).not.toContain('email');
  expect(push).not.toContain('data');
});
