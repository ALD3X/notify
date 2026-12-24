// À copier dans chaque app, côté serveur uniquement (Nest, ou route handler Next).
// Ne mets jamais NOTIFY_API_KEY dans une variable NEXT_PUBLIC_ ni dans l'app mobile.

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const { NOTIFY_URL, NOTIFY_API_KEY } = process.env;
  if (!NOTIFY_URL || !NOTIFY_API_KEY) {
    throw new Error('NOTIFY_URL et NOTIFY_API_KEY doivent être définies');
  }
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${NOTIFY_URL}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': NOTIFY_API_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5_000),
    }).catch(() => null);

    if (res?.ok) return res;
    if (res && res.status < 500) {
      // La requête est refusée : la renvoyer ne changerait rien.
      throw new Error(`notify ${res.status} : ${await res.text()}`);
    }
    if (attempt === 3) {
      throw new Error(`notify ne répond pas (${res?.status ?? 'réseau'})`);
    }
    // Réessayer est sans risque : idempotencyKey évite les doublons.
    await new Promise((resolve) => setTimeout(resolve, attempt * 500));
  }
}

export interface NotifyInput {
  userId: string;
  event: string;
  /** Unique par événement métier, ex. "order42:shipped" */
  idempotencyKey: string;
  /** Sans adresse, seul le push part. */
  email?: string;
  data?: Record<string, unknown>;
  /**
   * Durée d'intérêt, en secondes. Un rappel « dans 15 minutes » retardé par une panne ne part
   * plus une fois ce délai passé. Avec sendAt, il court à partir de cette date.
   */
  ttl?: number;
  /** Date d'envoi souhaitée, dans l'année qui vient. Sans elle, dès que possible. */
  sendAt?: Date;
}

/**
 * Ce que le service a accepté, par canal. L'envoi lui-même se fait juste après. Un appel
 * rejoué renvoie l'état actuel du message.
 */
export interface NotifyResult {
  channel: 'email' | 'push';
  id?: string;
  status: 'queued' | 'sent' | 'skipped' | 'failed' | 'canceled';
  /** Quand il partira, s'il attend sendAt ou l'ouverture des envois. */
  dueAt?: string;
}

export async function notify(input: NotifyInput): Promise<NotifyResult[]> {
  return (await call('POST', '/notify', input)).json();
}

/**
 * Renonce à un message qui n'est pas encore parti, comme le rappel d'un rendez-vous annulé.
 * Renvoie faux s'il est trop tard, ou s'il n'existe pas.
 */
export async function cancelNotification(idempotencyKey: string): Promise<boolean> {
  const { canceled } = await (await call('DELETE', '/notify', { idempotencyKey })).json();
  return canceled > 0;
}

/** fid : Firebase Installation ID. token : ancien identifiant, déprécié par Firebase. */
export type Device = { fid: string } | { token: string };

/** À appeler quand l'app mobile reçoit son FID, puis à chaque lancement. */
export async function registerDevice(userId: string, device: Device): Promise<void> {
  await call('POST', '/devices', { userId, ...device });
}

/** À appeler à la déconnexion. */
export async function unregisterDevice(device: Device): Promise<void> {
  await call('DELETE', '/devices', device);
}

/** À appeler quand un utilisateur supprime son compte : efface son nom, ses adresses, ses appareils. */
export async function forgetUser(userId: string): Promise<void> {
  await call('DELETE', '/users', { userId });
}

/** Les réglages du SDK Firebase et la clé Web Push. Rien de secret. */
export interface WebPushConfig {
  firebase: Record<string, string>;
  vapidKey: string;
}

/** À transmettre au navigateur, pour qu'il s'inscrive aux push. */
export async function webPushConfig(): Promise<WebPushConfig> {
  return (await call('GET', '/devices/config')).json();
}

export type AlertLevel = 'log' | 'warn' | 'error' | 'critical';

export interface AlertInput {
  /**
   * log : à garder en trace. warn : à surveiller. error : quelque chose ne marche plus.
   * critical : plus rien ne marche.
   */
  level: AlertLevel;
  title: string;
  detail?: string;
  /** Le même pour toutes les répétitions d'un problème. Le titre, par défaut. */
  key?: string;
}

/** Signale un problème de l'app. Le dashboard décide qui en est prévenu, et comment. */
export async function raiseAlert(input: AlertInput): Promise<void> {
  await call('POST', '/alerts', input);
}

/** Annonce que le problème est réglé. */
export async function resolveAlert(key: string): Promise<void> {
  await call('POST', '/alerts/resolve', { key });
}
