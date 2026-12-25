import { beforeEach, expect, test, vi } from 'vitest';
import { getApp } from '@/lib/api';
import { mutate } from '@/lib/api-call';
import { getStats } from '@/lib/api-log';

const session = vi.hoisted(() => ({ token: 'jeton' as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (session.token ? { value: session.token } : undefined),
  }),
}));
// Comme les vraies fonctions de Next : elles interrompent le rendu.
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirection ${path}`);
  },
  notFound: () => {
    throw new Error('page introuvable');
  },
}));

const fetchMock = vi.fn<typeof fetch>();
const reply = (status: number, body?: unknown) =>
  fetchMock.mockResolvedValue(new Response(body ? JSON.stringify(body) : null, { status }));

beforeEach(() => {
  session.token = 'jeton';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

test("sans session, renvoie à la connexion sans appeler l'API", async () => {
  session.token = undefined;
  await expect(getApp('boutique')).rejects.toThrow('redirection /login');
  expect(fetchMock).not.toHaveBeenCalled();
});

test('joint la session, et renvoie à la connexion quand elle a expiré', async () => {
  reply(401);
  await expect(getApp('boutique')).rejects.toThrow('redirection /login');
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('http://localhost:3100/admin/apps/boutique');
  expect(init?.headers).toMatchObject({ Authorization: 'Bearer jeton' });
});

test("un identifiant ne peut pas viser une autre adresse de l'API", async () => {
  reply(404);
  await expect(getApp('../stats?app=x')).rejects.toThrow('page introuvable');
  expect(fetchMock.mock.calls[0][0]).toBe(
    'http://localhost:3100/admin/apps/..%2Fstats%3Fapp%3Dx',
  );
});

test("une page que les droits ne montrent pas n'existe pas", async () => {
  reply(403, { message: "Vous n'avez pas accès." });
  await expect(getApp('boutique')).rejects.toThrow('page introuvable');
  await expect(getStats({ period: '7' }, 'boutique')).rejects.toThrow('page introuvable');
});

test("une période refusée s'explique, une panne affiche la page d'erreur", async () => {
  reply(400, { message: ['Date invalide.', 'Un an au plus.'] });
  expect(await getStats({ period: '7' })).toEqual({
    ok: false,
    error: 'Date invalide. Un an au plus.',
  });
  fetchMock.mockRejectedValue(new TypeError('fetch failed'));
  await expect(getStats({ period: '7' })).rejects.toThrow("L'API a répondu trop tard");
});

test('une modification renvoie toujours un message prêt à afficher', async () => {
  reply(204);
  expect(await mutate('DELETE', '/apps/x')).toEqual({ ok: true, data: null });
  reply(409, { message: 'Déjà pris.' });
  expect(await mutate('POST', '/apps')).toEqual({ ok: false, error: 'Déjà pris.', status: 409 });
  fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
  expect(await mutate('POST', '/apps')).toEqual({
    ok: false,
    error: 'Le service de notifications a renvoyé une erreur (502).',
  });
  fetchMock.mockRejectedValue(new TypeError('fetch failed'));
  expect(await mutate('POST', '/apps')).toEqual({
    ok: false,
    error: 'Le service de notifications ne répond pas.',
  });
});
