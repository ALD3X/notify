import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SendTable } from '@/components/send-table';
import type { Send } from '@/lib/types';
import { send } from './fixtures';

export const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const failed: Send = {
  ...send,
  status: 'failed',
  error: 'SendGrid 403 : Unverified sender',
  sentAt: null,
  resendable: true,
};
export const table = (more: Partial<Send>, writable?: string[]) => (
  <SendTable
    sends={[{ ...failed, ...more }]}
    timezone="Europe/Paris"
    label="Journal"
    writable={writable}
  />
);
