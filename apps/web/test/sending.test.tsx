import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { PausedActions } from '@/components/paused-actions';
import { ResendAll } from '@/components/resend';
import { SendTable } from '@/components/send-table';
import { discardWaiting, resend, sendNow, setPaused } from '@/lib/sending-actions';
import type { Send } from '@/lib/types';
import { send } from './fixtures';

vi.mock('@/lib/sending-actions', () => ({
  discardWaiting: vi.fn(),
  resend: vi.fn(),
  sendNow: vi.fn(),
  setPaused: vi.fn(),
}));

const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const failed: Send = {
  ...send,
  status: 'failed',
  error: 'SendGrid 403 : Unverified sender',
  sentAt: null,
  resendable: true,
};
const table = (more: Partial<Send>, writable?: string[]) => (
  <SendTable
    sends={[{ ...failed, ...more }]}
    timezone="Europe/Paris"
    label="Journal"
    writable={writable}
  />
);

test("un échec se renvoie depuis sa ligne, si les droits et le contenu le permettent", async () => {
  vi.mocked(resend).mockResolvedValue({ count: 1 });
  const { rerender } = render(table({}));
  expect(screen.queryByRole('button')).toBeNull(); // journal en lecture seule
  rerender(table({ resendable: false }, ['boutique']));
  expect(screen.queryByRole('button')).toBeNull();
  rerender(table({}, ['agenda']));
  expect(screen.queryByRole('button')).toBeNull();

  rerender(table({}, ['boutique']));
  await click('Renvoyer');
  expect(resend).toHaveBeenCalledWith('boutique', { id: 'n1' });
  expect(await screen.findByText(/1 message repart/)).toBeTruthy();
});

test("un message renvoyé ne compte que l'attente depuis son renvoi", () => {
  render(
    table({
      status: 'sent',
      error: null,
      queuedAt: '2026-12-24T13:00:00Z',
      sentAt: '2026-12-24T13:00:02Z',
      resendable: false,
    }),
  );
  expect(screen.getByText(/^Renvoyé, parti en 2/)).toBeTruthy();
});

test("un message prévu dit quand il part, et pourquoi, et peut partir tout de suite", async () => {
  vi.mocked(sendNow).mockResolvedValue({});
  const planned: Partial<Send> = {
    status: 'queued',
    error: null,
    resendable: false,
    planned: true,
    dueAt: '2026-12-25T07:00:00Z',
  };
  const { rerender } = render(table(planned));
  expect(screen.getByText(/^Part le 25 déc\. à 08:00, à l'ouverture des envois/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  rerender(table({ ...planned, sendAt: '2026-12-25T07:00:00Z' }, ['boutique']));
  expect(screen.getByText(/à la demande de l'app/)).toBeTruthy();
  await click('Envoyer maintenant');
  expect(sendNow).toHaveBeenCalledWith('boutique', 'n1');
});

test("l'attente voulue ne compte pas dans le délai d'envoi", () => {
  render(
    table({
      status: 'sent',
      error: null,
      createdAt: '2026-12-24T20:00:00Z',
      dueAt: '2026-12-25T07:00:00Z',
      sentAt: '2026-12-25T07:00:01Z',
      resendable: false,
    }),
  );
  expect(screen.getByText(/^Parti en 1/)).toBeTruthy();
});

test('renvoyer tous les échecs se confirme, et dit combien repartent', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  vi.mocked(resend).mockResolvedValueOnce({ count: 312 }).mockResolvedValueOnce({ count: 0 });
  const filter = { period: '7', event: 'order.paid' };
  const { rerender } = render(<ResendAll app="boutique" filter={filter} any />);
  await click('Renvoyer tous ces échecs');
  expect(resend).not.toHaveBeenCalled();
  await click('Renvoyer tous ces échecs');
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(resend).toHaveBeenCalledWith('boutique', filter);
  expect(await screen.findByText(/312 messages repartent/)).toBeTruthy();
  // Repartis, ils quittent le journal des échecs : le résultat reste lisible.
  rerender(<ResendAll app="boutique" filter={filter} any={false} />);
  expect(screen.getByText(/312 messages repartent/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  rerender(<ResendAll app="boutique" filter={filter} any />);
  await click('Renvoyer tous ces échecs');
  expect(await screen.findByText(/^Rien à renvoyer/)).toBeTruthy();
});

test('une app suspendue propose de reprendre, ou d’abandonner ce qui attend', async () => {
  vi.mocked(setPaused).mockResolvedValue({ saved: true });
  vi.mocked(discardWaiting).mockResolvedValue({ saved: true });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const { rerender } = render(<PausedActions app="boutique" waiting={2} />);
  await click('Reprendre les envois');
  expect(setPaused).toHaveBeenCalledWith('boutique', false);
  await click(/^Abandonner 2/);
  expect(confirm).toHaveBeenCalled();
  expect(discardWaiting).toHaveBeenCalledWith('boutique');
  rerender(<PausedActions app="boutique" waiting={0} />);
  expect(screen.queryByRole('button', { name: /^Abandonner/ })).toBeNull();
});
