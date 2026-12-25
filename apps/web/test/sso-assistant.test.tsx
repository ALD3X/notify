import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { saveSso } from '@/lib/sso-actions';
import { click, CLIENT, draft, fill, link, live, none, TENANT, title, view } from './sso-setup';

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

test("s'ouvre là où la configuration en est", async () => {
  for (const [sso, button, expected] of [
    [none, 'Configurer la connexion', 'Quel compte utilisent vos collègues\u00a0?'],
    [draft, 'Terminer la configuration', 'Connectez-vous pour essayer'],
    [live, 'Modifier', 'Inscrivez le dashboard chez Microsoft'],
    [live, 'Régler les mots de passe', 'Gardez-vous les comptes locaux\u00a0?'],
  ] as const) {
    const { unmount } = render(view(sso));
    await click(button);
    expect(title()).toBe(expected);
    unmount();
  }
});

test("chez Microsoft, l'annuaire suffit à former l'adresse du fournisseur", async () => {
  const { rerender } = render(view(none));
  await click('Configurer la connexion');
  await click('Continuer');
  expect(screen.getByLabelText('Adresse de retour').textContent).toBe(
    'https://notifs.exemple.fr/login/sso/callback',
  );
  await fill("ID d'application (client)", ` ${CLIENT} `);
  await fill("ID de l'annuaire (locataire)", TENANT);
  await fill('Valeur du secret', 'abc~def');
  await fill("Date d'expiration", '2027-06-12');
  vi.mocked(saveSso).mockResolvedValueOnce({ ok: false, error: 'le secret est faux.' });
  await click('Continuer');
  expect(await screen.findByText('le secret est faux.')).toBeTruthy();

  vi.mocked(saveSso).mockResolvedValueOnce({ ok: true, data: null });
  await click('Continuer');
  expect(saveSso).toHaveBeenLastCalledWith({
    issuer: link.issuer,
    clientId: CLIENT,
    secret: 'abc~def',
    name: undefined,
    expiresOn: '2027-06-12',
  });
  rerender(view(draft));
  expect(title()).toBe('Connectez-vous pour essayer');
});

test('Google ne demande ni adresse ni date, un autre fournisseur demande son nom', async () => {
  render(view(none));
  await click('Configurer la connexion');
  await userEvent.click(screen.getByLabelText(/^Google/));
  await click('Continuer');
  expect(screen.queryByLabelText("Date d'expiration")).toBeNull();
  vi.mocked(saveSso).mockResolvedValue({ ok: false, error: 'non' });
  await fill('ID client', 'x.apps.googleusercontent.com');
  await fill('Valeur du secret', 's');
  await click('Continuer');
  expect(vi.mocked(saveSso).mock.lastCall![0].issuer).toBe('https://accounts.google.com');

  await click('Retour');
  await userEvent.click(screen.getByLabelText(/^Un autre fournisseur/));
  await click('Continuer');
  await fill(/^Adresse du fournisseur/, 'https://sso.exemple.fr');
  await fill(/^Son nom/, 'Mon Okta');
  await fill(/^Identifiant du client/, 'notify');
  await fill('Valeur du secret', 's');
  await click('Continuer');
  expect(vi.mocked(saveSso).mock.lastCall![0]).toMatchObject({
    issuer: 'https://sso.exemple.fr',
    name: 'Mon Okta',
  });
});
