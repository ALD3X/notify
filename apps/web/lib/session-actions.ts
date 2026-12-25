'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { mutate, SESSION_COOKIE } from './api';
import { keep, openSession, post } from './session';

/** Dit que le mot de passe était bon, le temps de donner le code. */
const CHALLENGE_COOKIE = 'notify_challenge';

const NO_ANSWER = 'Le service de notifications ne répond pas.';

const failure = (res: Response) =>
  `Le service de notifications a renvoyé une erreur (${res.status}).`;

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
  // Sa double authentification est active : le mot de passe ne suffit pas.
  const { challenge, maxAge } = await res.clone().json();
  if (!challenge) return openSession(res);
  await keep(CHALLENGE_COOKIE, challenge, maxAge);
  redirect('/login/code');
}

/** Le second facteur, après le mot de passe. */
export async function loginWithCode(
  _previous: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const jar = await cookies();
  const challenge = jar.get(CHALLENGE_COOKIE)?.value;
  if (!challenge) redirect('/login?compte=local');
  const res = await post('/login/code', { challenge, code: form.get('code') });
  if (!res) return { error: NO_ANSWER };
  if (res.status === 401) return { error: "Ce code n'est pas le bon, ou il a déjà servi." };
  if (res.status >= 500) return { error: failure(res) };
  if (!res.ok) return { error: [(await res.json()).message].flat().join(' ') };
  jar.delete(CHALLENGE_COOKIE);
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
export async function acceptInvitation(token: string, form: FormData): Promise<{ error?: string }> {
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
