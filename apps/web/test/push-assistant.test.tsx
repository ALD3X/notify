import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { PushAssistant } from '@/app/(admin)/apps/[id]/settings/push/push-assistant';
import { onPushReceived, registerBrowser } from '@/lib/browser-push';
import {
  registerDevices,
  saveFirebaseKey,
  saveWebPushKey,
  sendTestPush,
} from '@/lib/push-actions';
import type { AppDetails, FirebaseApp } from '@/lib/types';

vi.mock('@/lib/browser-push', () => ({ registerBrowser: vi.fn(), onPushReceived: vi.fn() }));
vi.mock('@/lib/push-actions', () => ({
  saveFirebaseKey: vi.fn(),
  removeFirebaseKey: vi.fn(),
  registerDevices: vi.fn(),
  saveWebPushKey: vi.fn(),
  sendTestPush: vi.fn(),
}));

const web: FirebaseApp = { platform: 'web', identifier: 'boutique', config: '{"appId":"1"}' };
const android: FirebaseApp = { platform: 'android', identifier: 'fr.exemple.app', config: '{}' };

const app: AppDetails = {
  id: 'boutique',
  senderName: 'Boutique',
  senderEmail: 'no-reply@exemple.fr',
  firebase: null,
  otherProjects: [],
  canSaveFirebaseKey: true,
  dryRun: false,
  devices: 0,
  keys: [],
  messages: [],
  timezone: 'Europe/Paris',
  waiting: 0,
  pausedAt: null,
  pausedBy: null,
  hourlyLimit: null,
  rights: { write: true, delete: true },
};

/** L'app avec un projet Firebase, et ce qui y est déjà prêt. */
const linked = (apps: FirebaseApp[] = [], webPushKey: string | null = null): AppDetails => ({
  ...app,
  firebase: {
    project: 'boutique-prod',
    keyId: 'abc123def',
    addedBy: 'moi@exemple.fr',
    addedAt: '2026-12-01T10:00:00Z',
    apps,
    webPushKey,
  },
});

const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const step = () => screen.getByRole('heading', { level: 3 }).textContent;
const drop = (content: string) =>
  userEvent.upload(
    screen.getByLabelText(/Choisissez le fichier/),
    new File([content], 'cle.json', { type: 'application/json' }),
  );

test("reprend à la première étape qui n'est pas faite", async () => {
  for (const [details, button, title] of [
    [app, 'Configurer les push', 'Reliez boutique à Firebase'],
    [linked(), 'Terminer la configuration', 'Choisissez les appareils'],
    [linked([web]), 'Terminer la configuration', 'Un réglage à faire à la main'],
    [linked([web], 'BNc3'), "Envoyer un push d'essai", 'Envoyez-vous un push'],
  ] as const) {
    const { unmount } = render(<PushAssistant app={details} />);
    await click(button);
    expect(step()).toBe(title);
    unmount();
  }
});

test('un changement de projet Firebase se confirme avant de renvoyer la même clé', async () => {
  vi.mocked(saveFirebaseKey)
    .mockResolvedValueOnce({ ok: false, status: 409, error: 'Clé du projet « autre ».' })
    .mockResolvedValueOnce({ ok: true, data: { verified: true } });
  render(<PushAssistant app={linked([web], 'BNc3')} />);
  await click('Modifier');
  await drop('{"project_id":"autre"}');
  await screen.findByText('Clé du projet « autre ».');
  const key = { json: '{"project_id":"autre"}' };
  expect(saveFirebaseKey).toHaveBeenLastCalledWith('boutique', key, false);

  await click('Changer de projet');
  expect(saveFirebaseKey).toHaveBeenLastCalledWith('boutique', key, true);
});

test("annuler le changement de projet n'envoie rien de plus", async () => {
  vi.mocked(saveFirebaseKey).mockResolvedValue({ ok: false, status: 409, error: 'Autre projet.' });
  render(<PushAssistant app={linked()} />);
  await click('Modifier');
  await drop('{}');
  await screen.findByText('Autre projet.');
  await click('Annuler');
  expect(screen.queryByText('Autre projet.')).toBeNull();
  expect(saveFirebaseKey).toHaveBeenCalledTimes(1);
});

test("un fichier trop gros n'est pas envoyé", async () => {
  render(<PushAssistant app={app} />);
  await click('Configurer les push');
  await drop('x'.repeat(20_001));
  await screen.findByText('Ce fichier est trop gros pour être une clé Firebase.');
  expect(saveFirebaseKey).not.toHaveBeenCalled();
});

test("reprend le projet d'une autre app sans fichier", async () => {
  vi.mocked(saveFirebaseKey).mockResolvedValue({ ok: true, data: { verified: true } });
  const otherProjects = [{ project: 'agenda-prod', apps: ['agenda', 'colocation'] }];
  render(<PushAssistant app={{ ...app, otherProjects }} />);
  await click('Configurer les push');
  await click('Utiliser agenda-prod');
  expect(saveFirebaseKey).toHaveBeenCalledWith('boutique', { from: 'agenda' }, false);
});

test("enregistre les appareils cochés, et saute les réglages Google s'il n'y en a pas", async () => {
  vi.mocked(registerDevices)
    .mockResolvedValueOnce({ ok: false, error: 'API désactivée.', link: 'https://exemple.fr/' })
    .mockResolvedValueOnce({ ok: true, data: null });
  const { rerender } = render(<PushAssistant app={linked()} />);
  await click('Terminer la configuration');
  await click('Continuer');
  await screen.findByText("Cochez au moins un type d'appareil.");
  expect(registerDevices).not.toHaveBeenCalled();

  await userEvent.click(screen.getByLabelText('App Android'));
  await userEvent.type(screen.getByLabelText('Nom du package'), 'fr.exemple.app');
  await click('Continuer');
  await screen.findByText('API désactivée.');
  const link = screen.getByRole<HTMLAnchorElement>('link', { name: /page de Google/ });
  expect(link.href).toBe('https://exemple.fr/');

  await click('Continuer');
  await screen.findByRole('heading', { name: 'Branchez boutique' });
  expect(registerDevices).toHaveBeenLastCalledWith('boutique', {
    web: false,
    android: 'fr.exemple.app',
    ios: undefined,
  });
  rerender(<PushAssistant app={linked([android])} />);
  expect(screen.queryByRole('button', { name: /Réglages Google/ })).toBeNull();
});

test('ne passe à la suite que si la clé Web Push est acceptée', async () => {
  vi.mocked(saveWebPushKey)
    .mockResolvedValueOnce({ ok: false, error: "C'est la clé privée." })
    .mockResolvedValueOnce({ ok: true, data: null });
  render(<PushAssistant app={linked([web])} />);
  await click('Terminer la configuration');
  await userEvent.type(screen.getByLabelText('Clé publique'), ' BNc3 ');
  await click('Continuer');
  await screen.findByText("C'est la clé privée.");
  expect(step()).toBe('Un réglage à faire à la main');
  await click('Continuer');
  await screen.findByRole('heading', { name: 'Branchez boutique' });
  expect(saveWebPushKey).toHaveBeenLastCalledWith('boutique', 'BNc3');
});

test("suit le push d'essai jusqu'à ce navigateur", async () => {
  let arrive = () => {};
  vi.mocked(onPushReceived).mockImplementation((callback) => {
    arrive = callback;
    return () => {};
  });
  vi.mocked(registerBrowser)
    .mockRejectedValueOnce(new Error('Les notifications sont bloquées.'))
    .mockResolvedValueOnce('fid-1');
  vi.mocked(sendTestPush).mockResolvedValue({ ok: true, data: null });
  render(<PushAssistant app={linked([web], 'BNc3')} />);
  await click("Envoyer un push d'essai");

  await click("M'envoyer un push");
  await screen.findByText('Les notifications sont bloquées.');
  expect(sendTestPush).not.toHaveBeenCalled();

  await click('Recommencer');
  await screen.findByText('Google a accepté le push. Il arrive…');
  expect(registerBrowser).toHaveBeenLastCalledWith({ appId: '1' }, 'BNc3');
  expect(sendTestPush).toHaveBeenCalledWith('boutique', 'fid-1');
  act(() => arrive());
  await screen.findByText('Le push est arrivé, tout fonctionne.');
});
