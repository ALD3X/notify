import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { RemoveSso } from '@/app/(admin)/admin/sso/remove-sso';
import { removeSso, requireSso, saveSso, startTrial } from '@/lib/sso-actions';
import { readOutcome } from '@/lib/sso-providers';
import { click, draft, linked, live, title, view } from './sso-setup';

vi.mock('@/lib/sso-actions', () => ({
  saveSso: vi.fn(),
  startTrial: vi.fn(),
  requireSso: vi.fn(),
  removeSso: vi.fn(),
}));
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, '', '/admin/sso');
});

test('sans changement, rien ne se dépose de nouveau', async () => {
  render(view(linked));
  await click('Modifier');
  const secret = screen.getByLabelText<HTMLInputElement>('Valeur du secret');
  expect(secret.required).toBe(false);
  await click('Continuer');
  expect(saveSso).not.toHaveBeenCalled();
  expect(title()).toBe('La connexion marche');
});

test("au retour d'un essai, l'assistant dit ce qu'il en est", async () => {
  window.history.replaceState(null, '', '/admin/sso?essai=secret');
  const { unmount } = render(view(draft, 'secret'));
  expect(title()).toBe('Connectez-vous pour essayer');
  expect(screen.getByText(/refuse le secret client/)).toBeTruthy();
  expect(window.location.search).toBe(''); // recharger la page ne le répète pas
  vi.mocked(startTrial).mockResolvedValue({ ok: false, error: 'Le fournisseur est injoignable.' });
  await click('Se connecter avec Microsoft');
  expect(await screen.findByText('Le fournisseur est injoignable.')).toBeTruthy();
  unmount();

  const other = render(view(live, 'other_account'));
  expect(screen.getByText(/un autre compte que le vôtre/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Relier mon compte' })).toBeTruthy();
  other.unmount();

  render(view(linked, 'ok'));
  expect(screen.getByText(/est relié à votre compte Microsoft/)).toBeTruthy();
});

test("n'impose ce compte qu'à qui est déjà entré avec", async () => {
  const { unmount } = render(view(live));
  await click('Régler les mots de passe');
  await userEvent.click(screen.getByLabelText(/^Microsoft seulement/));
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Terminer' }).disabled).toBe(true);
  expect(screen.getByText(/Reliez d'abord votre propre compte/)).toBeTruthy();
  unmount();

  vi.mocked(requireSso).mockResolvedValue({ ok: true, data: null });
  render(view(linked));
  await click('Régler les mots de passe');
  await userEvent.click(screen.getByLabelText(/^Microsoft seulement/));
  await click('Terminer');
  expect(requireSso).toHaveBeenCalledWith(true);
});

test('retirer ce compte dit combien de personnes seront sans accès', async () => {
  vi.mocked(removeSso).mockResolvedValue({ ok: true, data: null });
  render(<RemoveSso name="Microsoft" withoutPassword={3} />);
  await click('Retirer');
  expect(removeSso).not.toHaveBeenCalled();
  expect(screen.getByText(/^3.personnes n'ont pas de mot de passe/)).toBeTruthy();
  await click('Retirer Microsoft');
  expect(removeSso).toHaveBeenCalled();
});

test("ne répète rien de ce que dit l'adresse", () => {
  expect(readOutcome('secret')).toBe('secret');
  for (const value of ['Appelez le 01', 'constructor', undefined, ['ok']]) {
    expect(readOutcome(value)).toBeNull();
  }
});
