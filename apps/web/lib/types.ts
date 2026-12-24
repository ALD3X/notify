export type Channel = 'email' | 'push';

/** Une valeur du graphique. at = heure locale, AAAA-MM-JJTHH:MM. */
export interface Point {
  at: string;
  email: number;
  push: number;
  failed: number;
}

export type Bucket = 'minute' | 'hour' | 'day' | 'week';

/** Suivi des emails par SendGrid. Reste à zéro tant que son webhook n'est pas branché. */
interface Tracking {
  delivered: number;
  opened: number;
  clicked: number;
  rejected: number;
  complained: number;
}

export interface Totals extends Tracking {
  email: number;
  push: number;
  failed: number;
  skipped: number;
  /** Partis après au moins un échec. */
  retried: number;
  users: number;
  /** Délais en secondes entre la demande de l'app et l'envoi. */
  median: number | null;
  p95: number | null;
}

export interface AppStats {
  id: string;
  firebaseProject: string | null;
  totals: Totals | null;
  previous: Totals | null;
  series: Point[];
}

export interface EventStats extends Tracking {
  app: string;
  event: string;
  channel: Channel;
  sent: number;
  previousSent: number;
  failed: number;
  skipped: number;
  queued: number;
  median: number | null;
  last: string;
}

/** Échecs du service (failed) et emails rejetés après leur départ (rejected). */
export interface Cause {
  app: string;
  event: string;
  channel: Channel;
  kind: 'failed' | 'rejected';
  cause: string | null;
  count: number;
  users: number;
  last: string;
}

export interface TopUser {
  app: string;
  userId: string;
  email: number;
  push: number;
  last: string;
}

/** Une ligne du journal. Le contenu du message n'y figure pas. */
export interface Send {
  id: string;
  app: string;
  event: string;
  channel: Channel;
  userId: string;
  recipient: string | null;
  status: 'queued' | 'sent' | 'skipped' | 'failed';
  error: string | null;
  attempts: number;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  complainedAt: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
}

export interface Stats {
  timezone: string;
  period: { from: string; to: string; bucket: Bucket };
  tracking: boolean;
  totals: Totals | null;
  previous: Totals | null;
  apps: AppStats[];
  events: EventStats[];
  hours: { weekday: number; hour: number; count: number }[];
  /** Envois partis en moins de 1 s, 5 s, 30 s, 5 min, puis au-delà. */
  delays: number[];
  causes: Cause[];
  users: TopUser[];
  queue: { waiting: number; retrying: number; oldest: string | null };
  devices: { total: number; users: number };
  recent: Send[];
}

export interface ApiKey {
  id: string;
  name: string;
  /** Début de la clé, vide pour les plus anciennes. */
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** title = objet de l'email ou titre du push. */
export interface Content {
  title: string;
  body: string;
}

export interface Message {
  event: string;
  email: Content | null;
  push: Content | null;
}

/** La clé Firebase d'une app. Sa partie secrète ne sort jamais de l'API. */
export interface FirebaseLink {
  project: string;
  keyId: string | null;
  /** null si la clé vient d'un fichier du serveur. */
  addedBy: string | null;
  addedAt: string | null;
}

export interface AppDetails {
  id: string;
  senderName: string;
  senderEmail: string;
  firebase: FirebaseLink | null;
  /** Faux si l'API n'a pas de ENCRYPTION_KEY. */
  canSaveFirebaseKey: boolean;
  devices: number;
  keys: ApiKey[];
  messages: Message[];
  timezone: string;
}

export interface TestReport {
  /** Le service tourne en mode simulation : rien n'est vraiment parti. */
  dryRun: boolean;
  results: {
    channel: Channel;
    status: 'queued' | 'sent' | 'skipped' | 'failed';
    error: string | null;
  }[];
}
