import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { InviteForm } from '@/app/(admin)/admin/users/new/invite-form';
import { InvitationForm } from '@/app/invitation/invitation-form';
import { invite } from '@/lib/account-actions';
import { acceptInvitation, readInvitation } from '@/lib/session-actions';
import { box, click, roles } from './access';

vi.mock('@/lib/account-actions', () => ({ invite: vi.fn(), saveRoles: vi.fn() }));
vi.mock('@/lib/role-actions', () => ({ saveRole: vi.fn() }));
vi.mock('@/lib/session-actions', () => ({ acceptInvitation: vi.fn(), readInvitation: vi.fn() }));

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
