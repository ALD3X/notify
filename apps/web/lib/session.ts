import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL, SESSION_COOKIE } from './api-call';
import { origin } from './origin';

/** Les appels faits sans être connecté. null si l'API ne répond pas. */
export const post = (path: string, body: unknown) =>
  fetch(`${API_URL}/admin${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);

/** Un cookie que le navigateur garde sans pouvoir le lire. */
export async function keep(name: string, value: string, maxAge: number) {
  (await cookies()).set(name, value, {
    httpOnly: true,
    secure: (await origin()).startsWith('https'), // http seulement en local
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}

/** Garde la session que l'API vient d'ouvrir, puis ouvre le dashboard. */
export async function openSession(res: Response): Promise<never> {
  const { token, maxAge } = await res.json();
  await keep(SESSION_COOKIE, token, maxAge);
  redirect('/');
}
