import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { RoleForm } from '@/app/(admin)/admin/roles/role-form';
import { RolesForm } from '@/app/(admin)/admin/users/[email]/roles-form';
import { saveRoles } from '@/lib/account-actions';
import { saveRole } from '@/lib/role-actions';
import { box, click, on, roles } from './access';

vi.mock('@/lib/account-actions', () => ({ invite: vi.fn(), saveRoles: vi.fn() }));
vi.mock('@/lib/role-actions', () => ({ saveRole: vi.fn() }));
vi.mock('@/lib/session-actions', () => ({ acceptInvitation: vi.fn(), readInvitation: vi.fn() }));

beforeEach(() => {
  vi.mocked(saveRole).mockResolvedValue({ saved: true });
  vi.mocked(saveRoles).mockResolvedValue({ ok: true, data: null });
});

test("modifier ou supprimer donne aussi le droit de lire, et l'enlever retire tout", async () => {
  render(<RoleForm apps={['agenda', 'boutique']} />);
  await userEvent.type(screen.getByLabelText('Nom'), 'Support');
  await userEvent.click(box('Modifier, boutique'));
  expect(box('Lire, boutique').checked).toBe(true);
  await userEvent.click(box('Supprimer, agenda'));
  await userEvent.click(box('Lire, agenda'));
  expect(box('Supprimer, agenda').checked).toBe(false);

  await click('Créer le rôle');
  expect(saveRole).toHaveBeenCalledWith(undefined, {
    name: 'Support',
    admin: false,
    permissions: [on('boutique', 'read', 'write')],
  });
});

test('un droit sur toutes les apps coche et fige celui de chaque app', async () => {
  render(<RoleForm apps={['boutique']} role={roles[1]} />);
  await userEvent.click(box('Lire, toutes les apps'));
  expect(box('Lire, boutique')).toMatchObject({ checked: true, disabled: true });
  expect(box('Modifier, boutique')).toMatchObject({ checked: false, disabled: false });
  await userEvent.click(box('Lire, toutes les apps'));
  expect(box('Lire, boutique')).toMatchObject({ checked: true, disabled: false });
});

test("le droit d'administration remplace le détail par app, sans l'oublier", async () => {
  render(<RoleForm apps={['boutique']} role={roles[1]} />);
  await userEvent.click(box(/^Administration/));
  expect(screen.queryByRole('table')).toBeNull();
  await userEvent.click(box(/^Administration/));
  expect(box('Lire, boutique').checked).toBe(true);
  await click('Enregistrer');
  expect(saveRole).toHaveBeenCalledWith('r2', {
    name: 'Support',
    admin: false,
    permissions: [on('boutique', 'read')],
  });
  expect(await screen.findByText('Enregistré.')).toBeTruthy();
});

test("les rôles cochés montrent aussitôt ce qu'ils permettent ensemble", async () => {
  render(<RolesForm email="lea@exemple.fr" roles={roles} current={['r2']} byGroup={[]} />);
  const rights = () => {
    const row = screen.getByRole('row', { name: /^boutique/ });
    return within(row).getAllByRole('cell').map((cell) => cell.firstElementChild?.getAttribute('aria-label'));
  };
  expect(rights()).toEqual(['Oui', 'Non', 'Non']);
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toHaveProperty('disabled', true);

  await userEvent.click(box(/^Ménage/));
  expect(rights()).toEqual(['Oui', 'Non', 'Oui']);
  await click('Enregistrer');
  expect(saveRoles).toHaveBeenCalledWith('lea@exemple.fr', ['r2', 'r3']);
  expect(await screen.findByText(/^Ce que/)).toBeTruthy();
  expect(box(/^Ménage/).checked).toBe(true); // l'envoi ne remet pas les cases à zéro

  await userEvent.click(box(/^Administrateur/));
  expect(screen.getByText(/^Tout, sur toutes les apps/)).toBeTruthy();
  for (const name of [/^Administrateur/, /^Ménage/, /^Support/]) await userEvent.click(box(name));
  expect(screen.getByText(/^Rien/)).toBeTruthy();
});

test("un rôle donné par un groupe ne s'enlève pas d'ici", async () => {
  vi.mocked(saveRoles).mockResolvedValue({ ok: true, data: null });
  render(<RolesForm email="lea@exemple.fr" roles={roles} current={['r2']} byGroup={['r2']} />);
  expect(box(/^Support/).disabled).toBe(true);
  expect(screen.getByText(/Donné par un groupe de l'entreprise/)).toBeTruthy();
  await userEvent.click(box(/^Ménage/));
  await click('Enregistrer');
  expect(saveRoles).toHaveBeenLastCalledWith('lea@exemple.fr', ['r3']);
});
