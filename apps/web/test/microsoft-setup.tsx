import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MicrosoftAssistant } from '@/app/(admin)/admin/microsoft/microsoft-assistant';
import type { Microsoft } from '@/lib/types';

export const CLIENT = '22222222-aaaa-4bbb-8ccc-000000000002';
export const TENANT = '11111111-aaaa-4bbb-8ccc-000000000001';
export const none: Microsoft = {
  link: null,
  canSave: true,
  dryRun: false,
  apps: [
    { id: 'boutique', senders: ['support@exemple.fr', '@exemple.fr'], sender: null },
    { id: 'agenda', senders: [], sender: null },
  ],
};
export const linked = (more: Partial<NonNullable<Microsoft['link']>> = {}): Microsoft => ({
  ...none,
  link: {
    tenant: TENANT,
    clientId: CLIENT,
    objectId: '33333333-aaaa-4bbb-8ccc-000000000003',
    everywhere: false,
    testedAt: null,
    expiresOn: '2027-06-12',
    savedAt: '2026-12-25T10:00:00Z',
    savedBy: 'moi@exemple.fr',
    ...more,
  },
});
export const tested = linked({ testedAt: '2026-12-25T11:00:00Z' });

export const show = (microsoft: Microsoft) =>
  render(<MicrosoftAssistant microsoft={microsoft} email="moi@exemple.fr" />);
export const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
export const title = () => screen.getByRole('heading', { level: 3 }).textContent;
export const fill = async (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, value);
};
