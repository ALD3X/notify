import type { Channel, Send } from './sends';
import type { AppStats, Bucket, Totals, Tracking } from './totals';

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
