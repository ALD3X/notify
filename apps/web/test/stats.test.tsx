import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AutoRefresh } from '@/components/auto-refresh';
import { Delta } from '@/components/delta';
import { SendTable } from '@/components/send-table';
import type { Send } from '@/lib/types';
import { send } from './fixtures';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
afterEach(() => vi.useRealTimers());

const later = (seconds: number) =>
  new Date(Date.parse(send.createdAt) + seconds * 1_000).toISOString();

test('un message de la cloche est affiché, puis lu', () => {
  const shown = { ...send, channel: 'inbox' as const, sentAt: send.createdAt };
  const table = (more: Partial<Send>) => (
    <SendTable sends={[{ ...shown, ...more }]} timezone="Europe/Paris" label="Journal" />
  );
  const { rerender } = render(table({}));
  expect(screen.getByText('Affiché')).toBeTruthy();
  rerender(table({ readAt: later(120) }));
  expect(screen.getByText('Lu')).toBeTruthy();
  expect(screen.getByText(/^Lu 2.min après$/)).toBeTruthy();
});

test("le journal montre l'étape la plus avancée de chaque envoi", () => {
  const cases: [Partial<Send>, string, string][] = [
    [{}, 'Envoyé', 'Parti en 2 s'],
    [{ deliveredAt: later(5), attempts: 2 }, 'Livré', 'Parti en 2 s, au 2e essai'],
    [{ deliveredAt: later(5), openedAt: later(120) }, 'Ouvert', 'Parti en 2 s, ouvert 2 min après'],
    [{ clickedAt: later(130) }, 'Cliqué', 'Parti en 2 s'],
    [{ clickedAt: later(130), complainedAt: later(140) }, 'Signalé comme spam', 'Parti en 2 s'],
    [{ rejectedAt: later(5), rejectReason: 'Invalid Address' }, 'Rejeté', "L'adresse n'existe pas"],
    [{ status: 'failed', error: 'SendGrid 403' }, 'Échec', 'SendGrid 403'],
    [{ status: 'skipped', error: 'Aucun appareil' }, 'Non envoyé', 'Aucun appareil'],
    [{ status: 'queued', sentAt: null }, 'En attente', ''],
    [{ status: 'queued', sentAt: null, error: 'Panne' }, 'Nouvel essai prévu', 'Panne'],
  ];
  const sends = cases.map(([change], i) => ({ ...send, id: String(i), ...change }));
  render(<SendTable sends={sends} timezone="Europe/Paris" label="Journal" />);
  const rows = screen.getAllByRole('row').slice(1); // sans l'en-tête
  expect(rows).toHaveLength(cases.length);
  rows.forEach((row, i) => {
    const [, state, detail] = cases[i];
    const cells = [...row.children].map((cell) => cell.textContent?.replace(/\s/g, ' '));
    expect(cells.slice(-2)).toEqual([state, detail]);
  });
});

test("une évolution n'est bonne ou mauvaise que si le sens compte", () => {
  const show = (props: Parameters<typeof Delta>[0]) => {
    const { container, unmount } = render(<Delta {...props} />);
    const delta = container.querySelector<HTMLElement>('.delta');
    const seen = delta && [delta.textContent?.replace(/\s/g, ' '), delta.dataset.tone];
    unmount();
    return seen;
  };
  expect(show({ now: 120, before: 100 })).toEqual(['+20 %', undefined]);
  expect(show({ now: 2, before: 4, better: 'down' })).toEqual(['−50 %', 'good']);
  expect(show({ now: 0.97, before: 0.98, unit: 'points', better: 'up' })).toEqual(['−1 pt', 'bad']);
  expect(show({ now: 5, before: 5, better: 'up' })).toEqual(['=', undefined]);
  expect(show({ now: 5, before: 0 })).toBeNull(); // rien à quoi comparer
});

test("se met à jour toute seule, sauf en pause ou si l'onglet est masqué", () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  render(<AutoRefresh seconds={3} readAt={send.createdAt} clock="11:00:00" />);
  act(() => vi.advanceTimersByTime(3_000));
  expect(router.refresh).not.toHaveBeenCalled();

  visibility.mockReturnValue('visible'); // l'onglet revient au premier plan
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(router.refresh).toHaveBeenCalledTimes(1);

  act(() => screen.getByRole('button', { name: 'Pause' }).click());
  act(() => vi.advanceTimersByTime(60_000));
  expect(router.refresh).toHaveBeenCalledTimes(1);
});
