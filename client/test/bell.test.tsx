import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { Bell } from '../bell';

const app = vi.fn<typeof fetch>();
beforeEach(() => {
  app.mockReset();
  vi.stubGlobal('fetch', app);
});

const item = (id: string, more = {}) => ({
  id,
  title: `Titre ${id}`,
  body: `Texte ${id}`,
  link: null,
  at: new Date(Date.now() - 5 * 60_000).toISOString(),
  read: false,
  ...more,
});
/** Ce que répond la route de l'app. */
const answers = (inbox: object) => app.mockImplementation(async () => Response.json(inbox));
const read = () =>
  app.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)).ids);
const bell = () => screen.getByRole('button', { name: /^Notifications/ });

test('montre combien de messages sont nouveaux, puis les marque lus en les affichant', async () => {
  answers({
    unread: 2,
    items: [item('a', { link: '/colis/1' }), item('b'), item('c', { read: true })],
    next: null,
  });
  render(<Bell />);
  expect(await screen.findByRole('button', { name: 'Notifications, 2 non lues' })).toBeTruthy();
  expect(bell().getAttribute('aria-expanded')).toBe('false');
  expect(read()).toEqual([]);

  await userEvent.click(bell());
  expect(screen.getByRole('region', { name: 'Notifications' })).toBeTruthy();
  const link = await screen.findByRole('link', { name: /^Nouveau : Titre a/ });
  expect(link.getAttribute('href')).toBe('/colis/1');
  expect(screen.getAllByText('il y a 5 minutes')).toHaveLength(3);
  expect(read()).toEqual([['a', 'b']]);

  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('region')).toBeNull();
  expect(document.activeElement).toBe(bell());
});

test('se ferme en cliquant ailleurs, et lit la suite à la demande', async () => {
  app.mockImplementation(async (url, init) =>
    init?.method === 'POST'
      ? new Response(null, { status: 204 })
      : Response.json(
          String(url).endsWith('?before=a')
            ? { unread: 1, items: [item('b')], next: null }
            : { unread: 2, items: [item('a')], next: 'a' },
        ),
  );
  render(<Bell url="/cloche" />);
  await userEvent.click(bell());
  await userEvent.click(await screen.findByRole('button', { name: 'Voir les précédentes' }));
  expect(await screen.findByText('Titre b')).toBeTruthy();
  expect(screen.getByText('Titre a')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Voir les précédentes' })).toBeNull();
  expect(read()).toEqual([['a'], ['b']]);
  await userEvent.click(document.body);
  expect(screen.queryByRole('region')).toBeNull();
});

test('se met à jour seule, sauf ouverte ou dans un onglet masqué, et supporte une panne', async () => {
  vi.useFakeTimers();
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  answers({ unread: 120, items: [item('a')], next: null });
  render(<Bell every={30} />);
  await wait(0);
  expect(bell().textContent).toBe('99+');
  await wait(30_000);
  expect(app).toHaveBeenCalledTimes(2);

  app.mockRejectedValue(new TypeError('fetch failed'));
  await wait(30_000);
  expect(bell().textContent).toBe('99+');

  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await wait(90_000);
  expect(app).toHaveBeenCalledTimes(3);
  visibility.mockReturnValue('visible');
  answers({ unread: 0, items: [], next: null });
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(bell().getAttribute('aria-label')).toBe('Notifications');
  await act(async () => bell().click());
  expect(screen.getByText("Aucune notification pour l'instant.")).toBeTruthy();
  const calls = app.mock.calls.length;
  await wait(90_000);
  expect(app).toHaveBeenCalledTimes(calls);
  vi.useRealTimers();
});
