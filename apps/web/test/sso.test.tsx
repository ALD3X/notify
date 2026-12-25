import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import InvitationPage from '@/app/invitation/page';
import LoginPage from '@/app/login/page';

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
