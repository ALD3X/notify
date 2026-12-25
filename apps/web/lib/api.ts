import 'server-only';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { type Period, withQuery } from './period';
import type {
  Alert,
  AlertDetails,
  AlertDevices,
  Alerting,
  App,
  AppDetails,
  HistoryEntry,
  LoginOptions,
  MessagesFile,
  Microsoft,
  Preview,
  PreviewInput,
  Role,
  Send,
  Session,
  Sso,
  Stats,
  TwoFactorSettings,
  User,
  Version,
} from './types';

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
  if (res?.status === 403) {
    const { code } = await res.clone().json().catch(() => ({}));
    if (code === 'two-factor') redirect('/double-authentification');
  }
  return res;
}

async function get<T>(path: string): Promise<T> {
  const res = await call('GET', path);
  // Une adresse mal formée ou interdite se présente comme une page qui n'existe pas.
  if (res && [400, 403, 404].includes(res.status)) notFound();
  if (!res?.ok) throw new Error(`L'API a répondu ${res?.status ?? 'trop tard'}`);
  return res.json();
}

export const appPath = (id: string) => `/apps/${encodeURIComponent(id)}`;
// Plusieurs parties d'une page les demandent : un seul appel suffit.
export const getSession = cache(() => get<Session>('/session'));
export const getApps = cache(() => get<App[]>('/apps'));
export const getApp = cache((id: string) => get<AppDetails>(appPath(id)));
export const messagePath = (id: string, event: string) =>
  `${appPath(id)}/messages/${encodeURIComponent(event)}`;
export const getVersions = (id: string, event: string) =>
  get<Version[]>(`${messagePath(id, event)}/versions`);
export const getMessagesFile = (id: string) => get<MessagesFile>(`${appPath(id)}/export`);

export type Result<T> =
  | { ok: true; data: T }
  /** link : la page où corriger le problème, quand il y en a une. */
  | { ok: false; error: string; status?: number; link?: string; code?: string };

const readError = (body: { message: string | string[] }) =>
  [body.message].flat().join(' ');

/** Comme get, mais une période refusée donne un message à afficher. */
async function getForPeriod<T>(path: string): Promise<Result<T>> {
  const res = await call('GET', path);
  if (res?.status === 403) notFound();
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

export const getUsers = () => get<User[]>('/users');
export const getRoles = () => get<Role[]>('/roles');
export const getHistory = (filters: { app?: string; email?: string; before?: string }) =>
  get<{ rows: HistoryEntry[]; next: string | null }>(withQuery('/history', filters));

export const getAlerts = (filters: { state?: string; app?: string; before?: string } = {}) =>
  get<{ rows: Alert[]; next: string | null }>(withQuery('/alerts', filters));
export const getAlert = (id: string) =>
  get<AlertDetails>(`/alerts/${encodeURIComponent(id)}`);
/** Règles, salons et réglages. Réservé aux administrateurs. */
export const getAlerting = () => get<Alerting>('/alerting');
/** Réservé aux administrateurs, lui aussi. */
export const getTwoFactor = () => get<TwoFactorSettings>('/two-factor');
export const getSso = () => get<Sso>('/sso');
export const getMicrosoft = () => get<Microsoft>('/microsoft');
export const getAlertDevices = () => get<AlertDevices>('/account/devices');

/** Ce qu'une personne demande d'un clic. Le message d'erreur est prêt à afficher. */
export async function mutate<T = null>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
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
  return { ok: false, error: readError(answer), status: res.status, link: answer.link, code: answer.code };
}

/** Sans réponse de l'API, la page de connexion propose le mot de passe, qui dira pourquoi. */
export const getLoginOptions = (): Promise<LoginOptions> =>
  fetch(`${API_URL}/admin/login`, { cache: 'no-store', signal: AbortSignal.timeout(5_000) })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`${res.status}`))))
    .catch(() => ({ sso: null, passwords: true }));

/** Ce que la personne recevra, par le même code que les envois. Rien ne s'enregistre. */
export const preview = (app: string, message: PreviewInput) =>
  mutate<Preview>('POST', `${appPath(app)}/preview`, message);
