import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import InvitationPage from '@/app/invitation/page';
import LoginPage from '@/app/login/page';
import { GET as start } from '@/app/login/sso/route';
import { GET as comeBack } from '@/app/login/sso/callback/route';

const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => jar,
  headers: async () =>
    new Headers({
      host: 'dashboard:3000',
      'x-forwarded-host': 'notifications.exemple.fr',
      'x-forwarded-proto': 'https',
    }),
}));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirection ${path}`);
  },
}));

const api = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', api);
});
const sent = () => JSON.parse(String(api.mock.lastCall![1]?.body));
const redirectUri = 'https://notifications.exemple.fr/login/sso/callback';
const flow = { state: 's', nonce: 'n', verifier: 'v' };

async function login(options: object, refus?: string, compte?: string) {
  api.mockResolvedValue(Response.json(options));
  render(await LoginPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ refus, compte }) }));
}
const microsoft = () => screen.queryByRole('link', { name: 'Se connecter avec Microsoft' });

const local = () => screen.queryByRole('link', { name: 'Se connecter avec un compte local' });

test("la page de connexion laisse le choix entre le compte de l'entreprise et un compte local", async () => {
  await login({ sso: 'Microsoft', passwords: true });
  expect(microsoft()?.getAttribute('href')).toBe('/login/sso');
  expect(local()?.getAttribute('href')).toBe('/login?compte=local');
  expect(screen.queryByLabelText('Mot de passe')).toBeNull();
  document.body.innerHTML = '';

  await login({ sso: 'Microsoft', passwords: true }, undefined, 'local');
  expect(screen.getByLabelText('Mot de passe')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Se connecter autrement' }).getAttribute('href')).toBe('/login');
});

test("sans compte d'entreprise, le mot de passe est demandé tout de suite", async () => {
  await login({ sso: null, passwords: true });
  expect(screen.getByLabelText('Mot de passe')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
});

test("si l'entreprise impose son compte, il n'y a plus de mot de passe", async () => {
  await login({ sso: 'Microsoft', passwords: false }, undefined, 'local');
  expect(microsoft()).toBeTruthy();
  expect(local()).toBeNull();
  expect(screen.queryByLabelText('Mot de passe')).toBeNull();
});

test("si l'API ne répond pas, le mot de passe reste proposé", async () => {
  api.mockRejectedValue(new TypeError('fetch failed'));
  render(await LoginPage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
  expect(microsoft()).toBeNull();
  expect(screen.getByLabelText('Mot de passe')).toBeTruthy();
});

test("explique un refus, sans jamais montrer ce que dit l'adresse", async () => {
  await login({ sso: 'Microsoft', passwords: false }, 'unknown');
  expect(screen.getByRole('alert').textContent).toMatch(/Demandez à un administrateur/);
  document.body.innerHTML = '';
  for (const refus of ['Votre compte est bloqué, appelez le 01', 'constructor']) {
    await login({ sso: 'Microsoft', passwords: false }, refus);
    expect(screen.queryByRole('alert')).toBeNull();
    document.body.innerHTML = '';
  }
});

test("la page d'invitation mène au compte de l'entreprise s'il est imposé", async () => {
  api.mockResolvedValue(Response.json({ sso: 'Microsoft', passwords: false }));
  render(await InvitationPage());
  expect(screen.getByRole('heading').textContent).toBe('Votre accès est prêt');
  expect(microsoft()).toBeTruthy();
});

test('envoie la personne chez le fournisseur, et garde de quoi la reconnaître', async () => {
  api.mockResolvedValue(Response.json({ url: 'https://login.exemple.fr/?state=s', flow }));
  await expect(start()).rejects.toThrow('redirection https://login.exemple.fr/?state=s');
  expect(sent()).toEqual({ redirectUri });
  expect(jar.set).toHaveBeenCalledWith('notify_sso', JSON.stringify(flow), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  });
  api.mockRejectedValue(new TypeError('fetch failed'));
  await expect(start()).rejects.toThrow('redirection /login?refus=down');
});

const back = () => comeBack(new Request('http://dashboard:3000/login/sso/callback?code=c&state=s'));

test("à son retour, la personne entre, et ce qui l'a reconnue ne sert plus", async () => {
  jar.get.mockReturnValue({ value: JSON.stringify(flow) });
  api.mockResolvedValue(Response.json({ token: 'jeton', maxAge: 86_400 }));
  await expect(back()).rejects.toThrow('redirection /');
  expect(sent()).toEqual({ callback: `${redirectUri}?code=c&state=s`, flow });
  expect(jar.delete).toHaveBeenCalledWith('notify_sso');
  expect(jar.set.mock.lastCall?.slice(0, 2)).toEqual(['notify_session', 'jeton']);
});

test('un refus ramène à la connexion, qui dit pourquoi', async () => {
  await expect(back()).rejects.toThrow('redirection /login?refus=failed'); // sans départ
  expect(api).not.toHaveBeenCalled();
  jar.get.mockReturnValue({ value: JSON.stringify(flow) });
  api.mockResolvedValue(Response.json({ code: 'unknown' }, { status: 403 }));
  await expect(back()).rejects.toThrow('redirection /login?refus=unknown');
  api.mockResolvedValue(new Response('panne', { status: 502 }));
  await expect(back()).rejects.toThrow('redirection /login?refus=down');
  expect(jar.set).not.toHaveBeenCalled();
});

test("un essai ramène l'administrateur à l'assistant, sans ouvrir d'autre session", async () => {
  jar.get.mockReturnValue({ value: JSON.stringify({ ...flow, trial: true }) });
  for (const [answer, outcome] of [
    [Response.json({ mine: true }), 'ok'],
    [Response.json({ mine: false }), 'other_account'],
    [Response.json({ message: 'secret', code: 'secret' }, { status: 403 }), 'secret'],
    [new Response('panne', { status: 502 }), 'down'],
  ] as const) {
    api.mockResolvedValue(answer);
    await expect(back()).rejects.toThrow(`redirection /admin/sso?essai=${outcome}`);
  }
  expect(String(api.mock.lastCall![0])).toMatch(/\/admin\/sso\/trial\/finish$/);
  expect(sent().flow).toEqual(flow);
  expect(jar.set).not.toHaveBeenCalled();
});
