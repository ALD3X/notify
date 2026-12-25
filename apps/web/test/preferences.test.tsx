import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { POST as choose } from '@/app/preferences/[token]/choices/route';
import PreferencesPage from '@/app/preferences/[token]/page';
import { POST as unsubscribe } from '@/app/preferences/[token]/unsubscribe/route';

vi.mock('next/headers', () => ({ cookies: vi.fn() }));
vi.mock('next/navigation', () => ({ notFound: vi.fn(), redirect: vi.fn() }));

const api = vi.fn<typeof fetch>();
beforeEach(() => {
  api.mockReset();
  vi.stubGlobal('fetch', api);
});
const params = Promise.resolve({ token: 'a b' });
const page = async (choices: object | null, saved?: string) => {
  api.mockResolvedValue(new Response(JSON.stringify(choices), { status: choices ? 200 : 404 }));
  render(await PreferencesPage({ params, searchParams: Promise.resolve({ saved }) }));
};
const choices = {
  name: 'Boutique',
  logo: null,
  event: 'promo',
  preferences: [
    { event: 'promo', label: 'Promotions', channels: { email: true, push: false } },
    { event: 'panier', label: 'Panier oublié', channels: { push: true } },
  ],
};
/** Ce que le navigateur envoie, puis où il est renvoyé. */
async function submit(...fields: [string, string][]) {
  const body = new URLSearchParams(fields);
  const res = await choose(new Request('http://x', { method: 'POST', body }), { params });
  return [res.status, res.headers.get('Location')];
}
const sent = () => {
  const [url, init] = api.mock.lastCall!;
  return [init?.method, new URL(String(url)).pathname, JSON.parse(String(init?.body))];
};

test('montre ce que la personne reçoit, et de quoi refuser en un clic', async () => {
  await page(choices, 'yes');
  const boxes = screen.getAllByRole<HTMLInputElement>('checkbox');
  expect(boxes.map((b) => [b.value, b.checked])).toEqual([
    ['promo email', true],
    ['promo push', false],
    ['panier push', true],
  ]);
  const stop = screen.getByRole('button', { name: 'Ne plus recevoir « Promotions » par email' });
  expect(stop.getAttribute('value')).toBe('promo email');
  expect(screen.getByRole('status').textContent).toBe('Vos choix sont enregistrés.');
});

test("n'offre pas de refuser ce qui l'est déjà, et explique un lien périmé", async () => {
  const [promo] = choices.preferences;
  await page({ ...choices, preferences: [{ ...promo, channels: { email: false } }] });
  expect(screen.queryByRole('button', { name: /Ne plus recevoir/ })).toBeNull();
  await page(null);
  expect(screen.getByText("Ce lien n'est plus valable")).toBeTruthy();
});

test('enregistre toutes les cases affichées, cochées ou non', async () => {
  api.mockResolvedValue(new Response(null, { status: 204 }));
  const shown = ['promo email', 'promo push', 'panier push'].map((b): [string, string] => ['shown', b]);
  expect(await submit(...shown, ['accepted', 'panier push'])).toEqual([303, '/preferences/a%20b?saved=yes']);
  expect(sent()).toEqual([
    'PUT',
    '/public/preferences/a%20b',
    {
      choices: [
        { event: 'promo', channel: 'email', accepted: false },
        { event: 'promo', channel: 'push', accepted: false },
        { event: 'panier', channel: 'push', accepted: true },
      ],
    },
  ]);
});

test("le bouton du haut ne refuse que l'email d'où vient la personne", async () => {
  api.mockResolvedValue(new Response(null, { status: 204 }));
  await submit(['stop', 'promo email'], ['shown', 'promo push'], ['shown', 'panier push']);
  expect(sent()[2]).toEqual({ choices: [{ event: 'promo', channel: 'email', accepted: false }] });
});

test('une panne se voit, et une messagerie sait qu’elle doit réessayer', async () => {
  api.mockRejectedValue(new TypeError('fetch failed'));
  expect(await submit(['stop', 'promo email'])).toEqual([303, '/preferences/a%20b?saved=no']);
  expect((await unsubscribe(new Request('http://x', { method: 'POST' }), { params })).status).toBe(503);
});
