import { beforeEach, expect, test, vi } from 'vitest';
import { GET as comeBack } from '@/app/login/sso/callback/route';
import { GET as start } from '@/app/login/sso/route';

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
