import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { RemoveSso } from '@/app/(admin)/admin/sso/remove-sso';
import { SsoAssistant } from '@/app/(admin)/admin/sso/sso-assistant';
import { removeSso, requireSso, saveSso, startTrial } from '@/lib/sso-actions';
import { type Outcome, readOutcome } from '@/lib/sso-providers';
import type { Sso, SsoLink } from '@/lib/types';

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

const TENANT = '11111111-aaaa-4bbb-8ccc-000000000001';
const CLIENT = '22222222-aaaa-4bbb-8ccc-000000000002';
const link: SsoLink = {
  issuer: `https://login.microsoftonline.com/${TENANT}/v2.0`,
  clientId: CLIENT,
  name: 'Microsoft',
  expiresOn: '2027-06-12',
  required: false,
  testedAt: null,
  savedAt: '2026-12-25T10:00:00Z',
  savedBy: 'moi@exemple.fr',
};
const none: Sso = {
  live: null,
  draft: null,
  canSave: true,
  me: { linked: false, password: true },
  withoutPassword: 0,
  groups: [],
};
const draft: Sso = { ...none, draft: link };
const live: Sso = { ...none, live: { ...link, testedAt: '2026-12-25T11:00:00Z' } };
const linked: Sso = { ...live, me: { linked: true, password: true } };

const view = (sso: Sso, outcome: Outcome | null = null) => (
  <SsoAssistant
    sso={sso}
    email="moi@exemple.fr"
    callback="https://notifs.exemple.fr/login/sso/callback"
    outcome={outcome}
  />
);
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const title = () => screen.getByRole('heading', { level: 3 }).textContent;
const fill = async (label: string | RegExp, value: string) => {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, value);
};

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
