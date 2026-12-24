'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL, mutate, SESSION_COOKIE } from './api';

const NO_ANSWER = 'Le service de notifications ne répond pas.';

/** Les appels faits sans être connecté. */
const post = (path: string, body: unknown) =>
  fetch(`${API_URL}/admin${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);

const failure = (res: Response) =>
  `Le service de notifications a renvoyé une erreur (${res.status}).`;

async function openSession(res: Response): Promise<never> {
  const { token, maxAge } = await res.json();
  const protocol = (await headers()).get('x-forwarded-proto');
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: protocol?.startsWith('https') ?? false, // http seulement en local
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
  redirect('/');
}

export type LoginState = { error: string; email: string } | null;

/** Renvoie l'erreur à afficher, ou redirige si la connexion réussit. */
export async function login(
  _previous: LoginState,
  form: FormData,
): Promise<LoginState> {
  const email = String(form.get('email'));
  const fail = (error: string) => ({ error, email });

  const res = await post('/login', { email, password: form.get('password') });
  if (!res) return fail(NO_ANSWER);
  if (res.status === 429) {
    return fail('Trop de tentatives. Nouvel essai possible dans 15 minutes.');
  }
  if (res.status === 400 || res.status === 401) {
    return fail('Email ou mot de passe incorrect.');
  }
  if (!res.ok) return fail(failure(res));
  return openSession(res);
}

export type Invited = { email: string } | { error: string };

/** La personne à qui s'adresse un lien d'invitation, s'il est encore valable. */
export async function readInvitation(token: string): Promise<Invited> {
  const res = await post('/invitation', { token });
  if (!res) return { error: NO_ANSWER };
  if (res.status >= 500) return { error: failure(res) };
  const { email, message } = await res.json();
  return res.ok ? { email } : { error: String(message) };
}

/** Enregistre le mot de passe choisi et connecte la personne. */
export async function acceptInvitation(
  token: string,
  _previous: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const res = await post('/invitation/accept', { token, password: form.get('password') });
  if (!res) return { error: NO_ANSWER };
  if (res.status >= 500) return { error: failure(res) };
  if (!res.ok) return { error: [(await res.json()).message].flat().join(' ') };
  return openSession(res);
}

export async function logout() {
  await mutate('POST', '/logout'); // si l'API ne répond pas, la session expirera
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/login');
}
