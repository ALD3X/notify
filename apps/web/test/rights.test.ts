import { expect, test } from 'vitest';
import { combine, describeRole } from '@/lib/rights';
import type { Permission, Right } from '@/lib/types';

const on = (app: string | null, ...rights: Right[]): Permission => ({
  app,
  read: rights.includes('read'),
  write: rights.includes('write'),
  delete: rights.includes('delete'),
});
const role = (...permissions: Permission[]) => ({ name: 'x', admin: false, permissions });

test("les droits de plusieurs rôles s'additionnent", () => {
  const { admin, permissions } = combine([
    role(on('boutique', 'read')),
    role(on('boutique', 'read', 'delete'), on('agenda', 'read')),
  ]);
  expect(admin).toBe(false);
  expect(permissions).toEqual([on('agenda', 'read'), on('boutique', 'read', 'delete')]);
});

test("un droit sur toutes les apps vaut pour chacune, et n'est pas répété", () => {
  const { permissions } = combine([
    role(on(null, 'read')),
    role(on('agenda', 'read'), on('boutique', 'read', 'write')),
  ]);
  expect(permissions).toEqual([on(null, 'read'), on('boutique', 'read', 'write')]);
});

test('sans rôle, aucun droit, et un seul rôle administrateur suffit', () => {
  expect(combine([])).toEqual({ admin: false, permissions: [] });
  expect(combine([role(), { ...role(), admin: true }]).admin).toBe(true);
});

test('un rôle se résume en une phrase', () => {
  expect(describeRole(role())).toBe('Aucun droit.');
  expect(describeRole(role(on(null, 'read'), on('boutique', 'read', 'write')))).toBe(
    'Toutes les apps : lire. boutique : lire, modifier.',
  );
  expect(describeRole({ ...role(), admin: true })).toMatch(/^Tous les droits/);
});
