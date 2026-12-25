import { screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { MicrosoftAssistant } from '@/app/(admin)/admin/microsoft/microsoft-assistant';
import { saveRegistration } from '@/lib/microsoft-actions';
import { click, CLIENT, fill, linked, none, show, TENANT, tested, title } from './microsoft-setup';

vi.mock('@/lib/sender-actions', () => ({ updateSender: vi.fn() }));
vi.mock('@/lib/microsoft-actions', () => ({
  saveRegistration: vi.fn(),
  removeRegistration: vi.fn(),
  sendTestMail: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());

test("s'ouvre là où la configuration en est", async () => {
  for (const [microsoft, button, expected] of [
    [none, 'Relier Microsoft 365', 'Inscrivez le service chez Microsoft'],
    [linked(), 'Terminer la configuration', 'Choisissez les boîtes ouvertes au service'],
    [tested, 'Envoyer un essai', 'Envoyez-vous un email'],
    [tested, 'Modifier', "L'inscription du service"],
  ] as const) {
    const { unmount } = show(microsoft);
    await click(button);
    expect(title()).toBe(expected);
    unmount();
  }
});

test("l'inscription est vérifiée avant de passer à la suite", async () => {
  const { rerender } = show(none);
  await click('Relier Microsoft 365');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /Boîtes ouvertes/ }).disabled).toBe(true);
  await fill("ID d'application (client)", ` ${CLIENT} `);
  await fill("ID de l'annuaire (locataire)", TENANT);
  await fill('Valeur du secret', 'abc~def');
  await fill("Date d'expiration", '2027-06-12');

  vi.mocked(saveRegistration).mockResolvedValueOnce({ ok: false, error: 'le secret est faux.' });
  await click('Continuer');
  expect(await screen.findByText('le secret est faux.')).toBeTruthy();
  expect(title()).toBe('Inscrivez le service chez Microsoft');

  vi.mocked(saveRegistration).mockResolvedValueOnce({ ok: true, data: null });
  await click('Continuer');
  expect(saveRegistration).toHaveBeenLastCalledWith({
    tenant: TENANT,
    clientId: CLIENT,
    secret: 'abc~def',
    expiresOn: '2027-06-12',
  });
  rerender(<MicrosoftAssistant microsoft={linked()} email="moi@exemple.fr" />);
  expect(title()).toBe('Choisissez les boîtes ouvertes au service');
});

test('corriger la date ne demande pas le secret, changer d’inscription si', async () => {
  show(tested);
  await click('Modifier');
  await click('Continuer');
  expect(saveRegistration).not.toHaveBeenCalled(); // rien n'a changé
  expect(title()).toBe('Choisissez les boîtes ouvertes au service');

  await click('Retour');
  const secret = () => screen.getByLabelText<HTMLInputElement>('Valeur du secret');
  expect(secret().required).toBe(false);
  await fill("ID d'application (client)", TENANT);
  expect(secret().required).toBe(true);
});
