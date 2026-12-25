import { beforeEach, expect, test, vi } from 'vitest';
import { acceptInvitation, login, loginWithCode, logout, readInvitation } from '@/lib/session-actions';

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

test("choisir son mot de passe connecte la personne invitée", async () => {
  fetchMock.mockResolvedValue(Response.json({ email: 'lea@exemple.fr' }));
  expect(await readInvitation('jeton-du-lien')).toEqual({ email: 'lea@exemple.fr' });
  // Le jeton part dans le corps de la requête, pas dans son adresse.
  expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3100/admin/invitation');
  expect(fetchMock.mock.calls[0][1]?.body).toBe('{"token":"jeton-du-lien"}');

  const form = new FormData();
  form.set('password', 'un mot de passe assez long');
  fetchMock.mockResolvedValue(Response.json({ token: 'session', maxAge: 600 }));
  await expect(acceptInvitation('jeton-du-lien', form)).rejects.toThrow('redirection /');
  expect(jar.set.mock.lastCall?.slice(0, 2)).toEqual(['notify_session', 'session']);
});

test("un lien qui ne marche plus s'explique, sans rien ouvrir", async () => {
  const refuse = (status: number, message: string | string[]) =>
    fetchMock.mockResolvedValue(Response.json({ message }, { status }));
  refuse(404, 'Ce lien a déjà servi.');
  expect(await readInvitation('x')).toEqual({ error: 'Ce lien a déjà servi.' });
  refuse(400, ['Choisissez 12 caractères au moins.']);
  expect(await acceptInvitation('x', new FormData())).toEqual({
    error: 'Choisissez 12 caractères au moins.',
  });
  fetchMock.mockRejectedValue(new TypeError('fetch failed'));
  expect(await readInvitation('x')).toEqual({
    error: 'Le service de notifications ne répond pas.',
  });
  expect(jar.set).not.toHaveBeenCalled();
});

test('avec la double authentification, le mot de passe mène au code', async () => {
  fetchMock.mockResolvedValue(Response.json({ challenge: 'défi', maxAge: 300 }));
  await expect(signIn()).rejects.toThrow('redirection /login/code');
  expect(jar.set.mock.calls.map(([name, value]) => [name, value])).toEqual([['notify_challenge', 'défi']]);

  const form = new FormData();
  form.set('code', '123456');
  await expect(loginWithCode({}, form)).rejects.toThrow('redirection /login?compte=local');
  jar.get.mockReturnValue({ value: 'défi' });
  fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
  expect((await loginWithCode({}, form)).error).toMatch(/pas le bon/);
  fetchMock.mockResolvedValue(Response.json({ token: 'jeton', maxAge: 600 }));
  await expect(loginWithCode({}, form)).rejects.toThrow('redirection /');
  expect(JSON.parse(String(fetchMock.mock.lastCall![1]?.body))).toEqual({ challenge: 'défi', code: '123456' });
  expect(jar.delete).toHaveBeenCalledWith('notify_challenge');
});
