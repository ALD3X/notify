import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { PushAssistant } from '@/app/(admin)/apps/[id]/settings/push/push-assistant';
import { saveFirebaseKey } from '@/lib/push-actions';
import { app } from './fixtures';
import { click, drop, linked, step, web } from './push-setup';

vi.mock('@/lib/browser-push', () => ({ registerBrowser: vi.fn(), onPushReceived: vi.fn() }));
vi.mock('@/lib/push-actions', () => ({
  saveFirebaseKey: vi.fn(),
  removeFirebaseKey: vi.fn(),
  registerDevices: vi.fn(),
  saveWebPushKey: vi.fn(),
  sendTestPush: vi.fn(),
}));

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
