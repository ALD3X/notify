import 'server-only';
import { cache } from 'react';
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
  Session,
  Sso,
  User,
  Version,
} from '@/lib/types';
import { API_URL, appPath, get, messagePath, mutate } from './api-call';
import { withQuery } from './period';

// Plusieurs parties d'une page les demandent : un seul appel suffit.
export const getSession = cache(() => get<Session>('/session'));
export const getApps = cache(() => get<App[]>('/apps'));
export const getApp = cache((id: string) => get<AppDetails>(appPath(id)));

export const getVersions = (id: string, event: string) =>
  get<Version[]>(`${messagePath(id, event)}/versions`);
export const getMessagesFile = (id: string) => get<MessagesFile>(`${appPath(id)}/export`);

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
export const getSso = () => get<Sso>('/sso');
export const getMicrosoft = () => get<Microsoft>('/microsoft');
export const getAlertDevices = () => get<AlertDevices>('/account/devices');

/** Sans réponse de l'API, la page de connexion propose le mot de passe, qui dira pourquoi. */
export const getLoginOptions = (): Promise<LoginOptions> =>
  fetch(`${API_URL}/admin/login`, { cache: 'no-store', signal: AbortSignal.timeout(5_000) })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`${res.status}`))))
    .catch(() => ({ sso: null, passwords: true }));

/** Ce que la personne recevra, par le même code que les envois. Rien ne s'enregistre. */
export const preview = (app: string, message: PreviewInput) =>
  mutate<Preview>('POST', `${appPath(app)}/preview`, message);
