import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { RoleForm } from '@/app/(admin)/admin/roles/role-form';
import { RolesForm } from '@/app/(admin)/admin/users/[email]/roles-form';
import { InviteForm } from '@/app/(admin)/admin/users/new/invite-form';
import { InvitationForm } from '@/app/invitation/invitation-form';
import { invite, saveRoles } from '@/lib/account-actions';
import { saveRole } from '@/lib/role-actions';
import { acceptInvitation, readInvitation } from '@/lib/session-actions';
import type { Permission, Right, Role } from '@/lib/types';

vi.mock('@/lib/account-actions', () => ({ invite: vi.fn(), saveRoles: vi.fn() }));
vi.mock('@/lib/role-actions', () => ({ saveRole: vi.fn() }));
vi.mock('@/lib/session-actions', () => ({ acceptInvitation: vi.fn(), readInvitation: vi.fn() }));

const on = (app: string | null, ...rights: Right[]): Permission => ({
  app,
  read: rights.includes('read'),
  write: rights.includes('write'),
  delete: rights.includes('delete'),
});
const roles: Role[] = [
  { id: 'r1', name: 'Administrateur', admin: true, permissions: [], users: [] },
  { id: 'r2', name: 'Support', admin: false, permissions: [on('boutique', 'read')], users: [] },
  { id: 'r3', name: 'Ménage', admin: false, permissions: [on('boutique', 'read', 'delete')], users: [] },
];
const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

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

test("une invitation refusée garde ce qui a été saisi", async () => {
  vi.mocked(invite).mockResolvedValue({ error: 'Cette personne a déjà un accès.' });
  render(<InviteForm roles={roles} timezone="Europe/Paris" sso={null} passwords />);
  await userEvent.type(screen.getByLabelText('Email'), 'lea@exemple.fr');
  await userEvent.click(box(/^Support/));
  await click("Créer le lien d'invitation");
  expect(await screen.findByText('Cette personne a déjà un accès.')).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe('lea@exemple.fr');
  expect(box(/^Support/).checked).toBe(true);
});

test("l'invitation donne un lien à transmettre", async () => {
  vi.mocked(invite).mockResolvedValue({
    link: {
      email: 'lea@exemple.fr',
      url: 'https://notifications.exemple.fr/invitation#jeton',
      expiresAt: '2026-12-31T10:00:00Z',
    },
  });
  render(<InviteForm roles={roles} timezone="Europe/Paris" sso={null} passwords />);
  await userEvent.type(screen.getByLabelText('Email'), 'lea@exemple.fr');
  await userEvent.click(box(/^Support/));
  await click("Créer le lien d'invitation");
  expect((await screen.findByLabelText('Lien à transmettre')).textContent).toBe(
    'https://notifications.exemple.fr/invitation#jeton',
  );
  expect(vi.mocked(invite).mock.calls[0][0]).toEqual(['r2']);
});

test("si l'entreprise impose son compte, l'invitation n'a pas de lien à transmettre", async () => {
  vi.mocked(invite).mockResolvedValue({
    link: {
      email: 'lea@exemple.fr',
      url: 'https://notifications.exemple.fr/invitation#jeton',
      expiresAt: '2026-12-31T10:00:00Z',
    },
  });
  render(<InviteForm roles={roles} timezone="Europe/Paris" sso="Microsoft" passwords={false} />);
  await userEvent.type(screen.getByLabelText('Email'), 'lea@exemple.fr');
  await userEvent.click(box(/^Support/));
  await click("Donner l'accès");
  expect(await screen.findByText(/peut entrer avec son compte Microsoft/)).toBeTruthy();
  expect(screen.getByLabelText('Adresse à transmettre').textContent).toBe(
    'https://notifications.exemple.fr',
  );
  expect(document.body.textContent).not.toContain('jeton');
});

test("la page d'invitation lit le jeton du lien et montre à qui il s'adresse", async () => {
  location.hash = '#jeton-du-lien';
  vi.mocked(readInvitation).mockResolvedValue({ email: 'lea@exemple.fr' });
  vi.mocked(acceptInvitation).mockResolvedValue({ error: 'Trop court.' });
  render(<InvitationForm sso="Microsoft" />);
  expect(await screen.findByDisplayValue('lea@exemple.fr')).toBeTruthy();
  expect(readInvitation).toHaveBeenCalledWith('jeton-du-lien');
  expect(screen.getByRole('link', { name: 'Se connecter avec Microsoft' })).toBeTruthy();
  await userEvent.type(screen.getByLabelText('Mot de passe'), 'un mot de passe assez long');
  await click('Enregistrer et se connecter');
  expect(vi.mocked(acceptInvitation).mock.calls[0][0]).toBe('jeton-du-lien');
  expect(await screen.findByText('Trop court.')).toBeTruthy();
});

test('un lien expiré mène à la connexion', async () => {
  vi.mocked(readInvitation).mockResolvedValue({ error: 'Ce lien a expiré.' });
  render(<InvitationForm sso={null} />);
  expect((await screen.findByRole('alert')).textContent).toBe('Ce lien a expiré.');
  expect(screen.getByRole('link', { name: 'Se connecter' })).toBeTruthy();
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
