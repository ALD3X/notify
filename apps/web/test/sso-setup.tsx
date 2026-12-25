import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SsoAssistant } from '@/app/(admin)/admin/sso/sso-assistant';
import type { Outcome } from '@/lib/sso-providers';
import type { Sso, SsoLink } from '@/lib/types';

export const TENANT = '11111111-aaaa-4bbb-8ccc-000000000001';
export const CLIENT = '22222222-aaaa-4bbb-8ccc-000000000002';
export const link: SsoLink = {
  issuer: `https://login.microsoftonline.com/${TENANT}/v2.0`,
  clientId: CLIENT,
  name: 'Microsoft',
  expiresOn: '2027-06-12',
  required: false,
  testedAt: null,
  savedAt: '2026-12-25T10:00:00Z',
  savedBy: 'moi@exemple.fr',
};
export const none: Sso = {
  live: null,
  draft: null,
  canSave: true,
  me: { linked: false, password: true },
  withoutPassword: 0,
  groups: [],
};
export const draft: Sso = { ...none, draft: link };
export const live: Sso = { ...none, live: { ...link, testedAt: '2026-12-25T11:00:00Z' } };
export const linked: Sso = { ...live, me: { linked: true, password: true } };

export const view = (sso: Sso, outcome: Outcome | null = null) => (
  <SsoAssistant
    sso={sso}
    email="moi@exemple.fr"
    callback="https://notifs.exemple.fr/login/sso/callback"
    outcome={outcome}
  />
);
export const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
export const title = () => screen.getByRole('heading', { level: 3 }).textContent;
export const fill = async (label: string | RegExp, value: string) => {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, value);
};
