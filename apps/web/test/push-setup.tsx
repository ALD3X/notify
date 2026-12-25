import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AppDetails, FirebaseApp } from '@/lib/types';
import { app } from './fixtures';

export const web: FirebaseApp = { platform: 'web', identifier: 'boutique', config: '{"appId":"1"}' };
export const android: FirebaseApp = { platform: 'android', identifier: 'fr.exemple.app', config: '{}' };

/** L'app avec un projet Firebase, et ce qui y est déjà prêt. */
export const linked = (apps: FirebaseApp[] = [], webPushKey: string | null = null): AppDetails => ({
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

export const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
export const step = () => screen.getByRole('heading', { level: 3 }).textContent;
export const drop = (content: string) =>
  userEvent.upload(
    screen.getByLabelText(/Choisissez le fichier/),
    new File([content], 'cle.json', { type: 'application/json' }),
  );
