import type { Channel, Send } from './sends';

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
  /** Partis par Microsoft 365 et par le serveur de secours, qui ne donnent pas de nouvelles. */
  microsoft: number;
  backup: number;
  delivered: number;
  opened: number;
  clicked: number;
  rejected: number;
  complained: number;
}

export interface Totals extends Tracking {
  email: number;
  push: number;
  /** Affichés dans la cloche, et lus. Rien n'est envoyé : ils ne comptent pas ailleurs. */
  inbox: number;
  read: number;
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
  refused: number;
  queued: number;
  /** Lus dans la cloche. */
  read: number;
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

export interface Stats {
  /** Quand les chiffres ont été lus. */
  at: string;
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
  queue: {
    waiting: number;
    retrying: number;
    oldest: string | null;
    /** Ceux qui attendent une date ou l'ouverture des envois, et le premier à partir. */
    planned: number;
    next: string | null;
  };
  devices: { total: number; users: number };
  recent: Send[];
}
