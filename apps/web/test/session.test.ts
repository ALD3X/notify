import { beforeEach, expect, test, vi } from 'vitest';
import { login, logout } from '@/lib/session-actions';

const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }));
const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({
  cookies: async () => jar,
  headers: async () => request.headers,
}));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirection ${path}`);
  },
}));

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.resetAllMocks();
  request.headers = new Headers();
  vi.stubGlobal('fetch', fetchMock);
});

const signIn = () => {
  const form = new FormData();
  form.set('email', 'lea@exemple.fr');
  form.set('password', 'secret');
  return login(null, form);
};

test('une connexion réussie pose un cookie que le navigateur ne peut pas lire', async () => {
  fetchMock.mockImplementation(async () => Response.json({ token: 'jeton', maxAge: 600 }));
  await expect(signIn()).rejects.toThrow('redirection /');
  expect(jar.set).toHaveBeenCalledWith('notify_session', 'jeton', {
    httpOnly: true,
    secure: false,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  });

  request.headers = new Headers({ 'x-forwarded-proto': 'https' });
  await expect(signIn()).rejects.toThrow('redirection /');
  expect(jar.set.mock.lastCall?.[2]).toMatchObject({ secure: true });
});

test("un échec garde l'email saisi et ne pose aucun cookie", async () => {
  for (const [status, message] of [
    [400, 'Email ou mot de passe incorrect.'],
    [401, 'Email ou mot de passe incorrect.'],
    [429, 'Trop de tentatives. Nouvel essai possible dans 15 minutes.'],
    [500, 'Le service de notifications a renvoyé une erreur (500).'],
  ] as const) {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    expect(await signIn()).toEqual({ email: 'lea@exemple.fr', error: message });
  }
  fetchMock.mockRejectedValue(new TypeError('fetch failed'));
  expect((await signIn())?.error).toBe('Le service de notifications ne répond pas.');
  expect(jar.set).not.toHaveBeenCalled();
});

test("la déconnexion efface le cookie même si l'API ne répond pas", async () => {
  jar.get.mockReturnValue({ value: 'jeton' });
  fetchMock.mockRejectedValue(new TypeError('fetch failed'));
  await expect(logout()).rejects.toThrow('redirection /login');
  expect(jar.delete).toHaveBeenCalledWith('notify_session');
});
