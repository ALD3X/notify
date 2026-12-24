'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL, mutate, SESSION_COOKIE } from './api';

export type LoginState = { error: string; email: string } | null;

/** Renvoie l'erreur à afficher, ou redirige si la connexion réussit. */
export async function login(
  _previous: LoginState,
  form: FormData,
): Promise<LoginState> {
  const email = String(form.get('email'));
  const fail = (error: string) => ({ error, email });

  let res: Response;
  try {
    res = await fetch(`${API_URL}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: form.get('password') }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return fail('Le service de notifications ne répond pas.');
  }
  if (res.status === 429) {
    return fail('Trop de tentatives. Nouvel essai possible dans 15 minutes.');
  }
  if (res.status === 400 || res.status === 401) {
    return fail('Email ou mot de passe incorrect.');
  }
  if (!res.ok) {
    return fail(`Le service de notifications a renvoyé une erreur (${res.status}).`);
  }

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

export async function logout() {
  await mutate('POST', '/logout'); // si l'API ne répond pas, la session expirera
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/login');
}
