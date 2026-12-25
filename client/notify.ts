// À copier dans chaque app, côté serveur uniquement (Nest, ou route handler Next).
// Ne mets jamais NOTIFY_API_KEY dans une variable NEXT_PUBLIC_ ni dans l'app mobile.

async function call(
  method: string,
  path: string,
  body?: unknown,
  timeout = 5_000,
): Promise<Response> {
  const { NOTIFY_URL, NOTIFY_API_KEY } = process.env;
  if (!NOTIFY_URL || !NOTIFY_API_KEY) {
    throw new Error('NOTIFY_URL et NOTIFY_API_KEY doivent être définies');
  }
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${NOTIFY_URL}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': NOTIFY_API_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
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

declare global {
  /**
   * Les messages écrits dans le dashboard. Vide au départ : tout est accepté. notify-types.mjs le
   * remplit, et un événement inconnu ou une variable oubliée devient une erreur TypeScript.
   */
  interface NotifyEvents {}
  type NotifyValue = string | number | boolean | null;
}

/** Un fichier joint à l'email. */
export interface Attachment {
  /** Avec son extension : devis-12.pdf. */
  filename: string;
  /** Un Buffer ou un Uint8Array, ou du texte déjà en base64. */
  content: Uint8Array | string;
  /** Deviné d'après l'extension. */
  contentType?: string;
}

/** Ce qui vaut pour toutes les personnes d'un envoi. */
interface CommonOptions {
  /** Unique par événement métier, ex. "order42:shipped" */
  idempotencyKey: string;
  /**
   * Durée d'intérêt, en secondes. Un rappel « dans 15 minutes » retardé par une panne ne part
   * plus une fois ce délai passé. Avec sendAt, il court à partir de cette date.
   */
  ttl?: number;
  /** Date d'envoi souhaitée, dans l'année qui vient. Sans elle, dès que possible. */
  sendAt?: Date;
  /**
   * La boîte Microsoft 365 d'où part l'email : l'adresse de connexion de la personne, ou une
   * adresse partagée, parmi celles ouvertes à l'app dans le dashboard. Sans elle, l'expéditeur de
   * l'app. Prends-la dans la session, jamais dans ce qu'envoie le navigateur : c'est écrire au nom
   * de cette personne.
   */
  from?: string;
  /**
   * Jointes à l'email : 10 fichiers et 5 Mo au plus en tout, ou 2 Mo si l'email part par
   * Microsoft 365. Au-delà, envoie un lien. Un email avec une pièce jointe ne se regroupe pas.
   */
  attachments?: Attachment[];
}

interface NotifyOptions extends CommonOptions {
  userId: string;
}

interface AnyMessage {
  event: string;
  /** Sans adresse, l'email ne part pas. */
  email?: string;
  data?: Record<string, unknown>;
}

/** Ce que demande chaque message connu. L'adresse peut manquer, mais pas être oubliée. */
type KnownMessage = {
  [E in keyof NotifyEvents]: { event: E } & (NotifyEvents[E] extends {
    channels: infer Channels;
    data: infer Data;
  }
    ? ('email' extends Channels ? { email: string | undefined } : { email?: string }) &
        (keyof Data extends never
          ? { data?: Record<string, unknown> }
          : { data: Data & Record<string, unknown> })
    : never);
}[keyof NotifyEvents];

export type NotifyInput = NotifyOptions &
  (keyof NotifyEvents extends never ? AnyMessage : KnownMessage);

/** inbox : la cloche, dans l'app elle-même. */
export type Channel = 'email' | 'push' | 'inbox';

/**
 * Ce que le service a accepté, par canal. L'envoi lui-même se fait juste après. Un appel
 * rejoué renvoie l'état actuel du message.
 */
export interface NotifyResult {
  channel: Channel;
  id?: string;
  /**
   * grouped : réuni avec d'autres dans un seul message. skipped : aucun appareil à joindre.
   * refused : la personne n'en veut pas.
   */
  status: 'queued' | 'sent' | 'grouped' | 'skipped' | 'refused' | 'failed' | 'canceled';
  /** Quand il partira, s'il attend sendAt, l'ouverture des envois, ou d'autres messages. */
  dueAt?: string;
}

export async function notify(input: NotifyInput): Promise<NotifyResult[]> {
  return (await call('POST', '/notify', encode(input), patience(input))).json();
}

type KnownEvent = keyof NotifyEvents extends never ? string : keyof NotifyEvents;

export interface NotifyManyInput extends CommonOptions {
  event: KnownEvent;
  /** 1 000 au plus, chacun une seule fois. data complète celui de l'envoi. */
  recipients: { userId: string; email?: string; data?: Record<string, unknown> }[];
  data?: Record<string, unknown>;
}

/**
 * Le même message à plusieurs personnes, en un appel. Si une ligne est fausse, rien n'est accepté.
 * Un appel rejoué ne double rien. Pour renoncer à celui d'une personne : cancelNotification avec
 * `${idempotencyKey}:${userId}`.
 */
export async function notifyMany(
  input: NotifyManyInput,
): Promise<{ userId: string; channels: NotifyResult[] }[]> {
  const res = await call('POST', '/notify/batch', encode(input), Math.max(30_000, patience(input)));
  return (await res.json()).results;
}

/** Un fichier met plus longtemps à arriver qu'un texte. */
const patience = ({ attachments }: CommonOptions) => (attachments?.length ? 30_000 : 5_000);

const encode = <Input extends CommonOptions>(input: Input) => ({
  ...input,
  attachments: input.attachments?.map(({ content, ...file }) => ({
    ...file,
    content: typeof content === 'string' ? content : Buffer.from(content).toString('base64'),
  })),
});

/**
 * Renonce à un message qui n'est pas encore parti, comme le rappel d'un rendez-vous annulé.
 * Renvoie faux s'il est trop tard, ou s'il n'existe pas.
 */
export async function cancelNotification(idempotencyKey: string): Promise<boolean> {
  const { canceled } = await (await call('DELETE', '/notify', { idempotencyKey })).json();
  return canceled > 0;
}

/** Un message de la cloche. */
export interface InboxItem {
  id: string;
  event: string;
  title: string;
  body: string;
  /** La page à ouvrir. */
  link: string | null;
  at: string;
  read: boolean;
}

export interface Inbox {
  /** 100 au plus. */
  unread: number;
  items: InboxItem[];
  /** À donner à before, pour lire la suite. */
  next: string | null;
}

/** Les messages de sa cloche, du plus récent au plus ancien, 20 à la fois. */
export async function getInbox(userId: string, before?: string): Promise<Inbox> {
  const query = new URLSearchParams({ userId, ...(before && { before }) });
  return (await call('GET', `/inbox?${query}`)).json();
}

/** Sans ids, toute la cloche est lue. */
export async function markRead(userId: string, ids?: string[]): Promise<void> {
  await call('POST', '/inbox/read', { userId, ids });
}

/** Un message que l'utilisateur peut refuser, et ce qu'il a choisi. */
export interface Preference {
  event: string;
  label: string;
  /** true : il le reçoit. Un canal absent n'est pas utilisé par ce message. */
  channels: Partial<Record<Channel, boolean>>;
}

export interface Preferences {
  preferences: Preference[];
  /** Une page toute faite où il choisit, à son nom. À ne donner qu'à lui. */
  url: string | null;
}

/** Pour montrer ces choix dans les réglages de l'app, ou mener à la page toute faite. */
export async function getPreferences(userId: string): Promise<Preferences> {
  return (await call('GET', `/preferences?userId=${encodeURIComponent(userId)}`)).json();
}

/** accepted : faux si l'utilisateur ne veut plus recevoir ce message par ce canal. */
export async function setPreference(
  userId: string,
  event: string,
  channel: Channel,
  accepted: boolean,
): Promise<void> {
  await call('PUT', '/preferences', { userId, event, channel, accepted });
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

/**
 * À appeler quand un utilisateur supprime son compte : efface son nom, ses adresses, ses
 * appareils et ses choix.
 */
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
