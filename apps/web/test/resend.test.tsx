import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { PausedActions } from '@/components/paused-actions';
import { ResendAll } from '@/components/resend';
import { discardWaiting, resend, setPaused } from '@/lib/sending-actions';
import { click } from './send-setup';

vi.mock('@/lib/sending-actions', () => ({
  discardWaiting: vi.fn(),
  resend: vi.fn(),
  sendNow: vi.fn(),
  setPaused: vi.fn(),
}));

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
