import 'server-only';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { type Period, withQuery } from './period';
import type { AppDetails, Send, Stats } from './types';

export const API_URL = process.env.API_URL ?? 'http://localhost:3100';
/** Adresse à donner aux apps : elles n'appellent pas forcément la même que le dashboard. */
export const NOTIFY_URL = process.env.NOTIFY_URL ?? API_URL;
export const SESSION_COOKIE = 'notify_session';

/**
 * Les appels à l'API partent du serveur Next : le navigateur ne la voit jamais.
 * Renvoie null si l'API ne répond pas.
 */
async function call(method: string, path: string, body?: unknown, timeout = 15_000) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect('/login');
  const res = await fetch(`${API_URL}/admin${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(timeout),
  }).catch(() => null);
  if (res?.status === 401) redirect('/login');
  return res;
}

async function get<T>(path: string): Promise<T> {
  const res = await call('GET', path);
  if (res?.status === 404) notFound();
  if (!res?.ok) throw new Error(`L'API a répondu ${res?.status ?? 'trop tard'}`);
  return res.json();
}

export const getSession = () => get<{ email: string }>('/session');
export const getApps = () => get<{ id: string }[]>('/apps');
export const appPath = (id: string) => `/apps/${encodeURIComponent(id)}`;
export const getApp = (id: string) => get<AppDetails>(appPath(id));

export type Result<T> =
  | { ok: true; data: T }
  /** link : la page où corriger le problème, quand il y en a une. */
  | { ok: false; error: string; status?: number; link?: string };

const readError = (body: { message: string | string[] }) =>
  [body.message].flat().join(' ');

/** Comme get, mais une période refusée donne un message à afficher. */
async function getForPeriod<T>(path: string): Promise<Result<T>> {
  const res = await call('GET', path);
  if (res?.status === 400) return { ok: false, error: readError(await res.json()) };
  if (!res?.ok) throw new Error(`L'API a répondu ${res?.status ?? 'trop tard'}`);
  return { ok: true, data: await res.json() };
}

export const getStats = (period: Period, app?: string) =>
  getForPeriod<Stats>(withQuery('/stats', { ...period, app }));

export interface LogFilters {
  app?: string;
  event?: string;
  channel?: string;
  state?: string;
  search?: string;
  before?: string;
}

export const getLog = (period: Period, filters: LogFilters) =>
  getForPeriod<{
    rows: Send[];
    next: string | null;
    period: Stats['period'];
    timezone: string;
  }>(
    withQuery('/notifications', { ...period, ...filters }),
  );

/** Une modification. Le message d'erreur est prêt à afficher. */
export async function mutate<T = null>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  timeout?: number,
): Promise<Result<T>> {
  const res = await call(method, path, body, timeout);
  if (!res) {
    return { ok: false, error: 'Le service de notifications ne répond pas.' };
  }
  const text = await res.text();
  if (res.ok) return { ok: true, data: text ? JSON.parse(text) : null };
  if (res.status >= 500) {
    return {
      ok: false,
      error: `Le service de notifications a renvoyé une erreur (${res.status}).`,
    };
  }
  const answer = JSON.parse(text);
  return { ok: false, error: readError(answer), status: res.status, link: answer.link };
}
