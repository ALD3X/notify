import { beforeEach, expect, test, vi } from 'vitest';
import { invite, removeUser } from '@/lib/account-actions';
import { mutate } from '@/lib/api';

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({ headers: async () => request.headers }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirection ${path}`);
  },
}));
vi.mock('@/lib/api', () => ({ mutate: vi.fn() }));

const form = new FormData();
form.set('email', ' lea@exemple.fr ');

beforeEach(() => {
  vi.mocked(mutate).mockResolvedValue({
    ok: true,
    data: { token: 'jeton', expiresAt: '2026-12-31T10:00:00Z' },
  });
});

test("le lien d'invitation reprend l'adresse du dashboard, et cache son jeton aux serveurs", async () => {
  request.headers = new Headers({
    host: 'dashboard:3000',
    'x-forwarded-host': 'notifications.exemple.fr',
    'x-forwarded-proto': 'https',
  });
  const { link } = await invite(['r1'], {}, form);
  expect(mutate).toHaveBeenCalledWith('POST', '/users', { email: 'lea@exemple.fr', roles: ['r1'] });
  expect(link?.url).toBe('https://notifications.exemple.fr/invitation#jeton');

  request.headers = new Headers({ host: 'localhost:3101' });
  expect((await invite([], {}, form)).link?.url).toBe('http://localhost:3101/invitation#jeton');
});

test("un refus garde l'email saisi", async () => {
  vi.mocked(mutate).mockResolvedValue({ ok: false, error: 'Déjà un accès.' });
  expect(await invite([], {}, form)).toEqual({ error: 'Déjà un accès.', email: 'lea@exemple.fr' });
});

test("une adresse ne peut pas viser une autre route de l'API", async () => {
  await expect(removeUser('../roles/x')).rejects.toThrow('redirection /admin/users');
  expect(mutate).toHaveBeenCalledWith('DELETE', '/users/..%2Froles%2Fx');
});
