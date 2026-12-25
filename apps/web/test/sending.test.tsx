import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { resend, sendNow } from '@/lib/sending-actions';
import type { Send } from '@/lib/types';
import { click, table } from './send-setup';

vi.mock('@/lib/sending-actions', () => ({
  discardWaiting: vi.fn(),
  resend: vi.fn(),
  sendNow: vi.fn(),
  setPaused: vi.fn(),
}));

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
