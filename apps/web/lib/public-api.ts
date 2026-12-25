import 'server-only';
import { API_URL } from './api-call';
import type { Channel, Preference } from './types';

// Les pages ouvertes à tous. Le lien reçu par email suffit : ni session, ni cookie.

export interface Choices {
  /** Le nom de l'expéditeur, et son logo. */
  name: string;
  logo: string | null;
  /** Le message d'où vient le lien. */
  event: string | null;
  preferences: Preference[];
}

export interface Choice {
  event: string;
  channel: Channel;
  accepted: boolean;
}

const call = (method: string, token: string, path = '', body?: unknown) =>
  fetch(`${API_URL}/public/preferences/${encodeURIComponent(token)}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });

/** null si le lien n'est pas valable. */
export async function getChoices(token: string): Promise<Choices | null> {
  const res = await call('GET', token);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`L'API a répondu ${res.status}`);
  return res.json();
}

export const saveChoices = async (token: string, choices: Choice[]) =>
  (await call('PUT', token, '', { choices }).catch(() => null))?.ok ?? false;

/** Renvoie le statut à donner à la messagerie, qui réessaie en cas de panne. */
export const unsubscribe = async (token: string) =>
  (await call('POST', token, '/unsubscribe').catch(() => null))?.status ?? 503;
