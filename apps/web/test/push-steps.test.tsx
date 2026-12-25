import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { PushAssistant } from '@/app/(admin)/apps/[id]/settings/push/push-assistant';
import { onPushReceived, registerBrowser } from '@/lib/browser-push';
import { registerDevices, saveWebPushKey, sendTestPush } from '@/lib/push-actions';
import { android, click, linked, step, web } from './push-setup';

vi.mock('@/lib/browser-push', () => ({ registerBrowser: vi.fn(), onPushReceived: vi.fn() }));
vi.mock('@/lib/push-actions', () => ({
  saveFirebaseKey: vi.fn(),
  removeFirebaseKey: vi.fn(),
  registerDevices: vi.fn(),
  saveWebPushKey: vi.fn(),
  sendTestPush: vi.fn(),
}));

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
