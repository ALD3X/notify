import type { Format } from '../email.js';

/** inbox : la cloche, dans l'app elle-même. */
export const CHANNELS = ['email', 'push', 'inbox'] as const;

export type Channel = (typeof CHANNELS)[number];

/**
 * grouped : réuni avec d'autres, dans un seul message. skipped : aucun appareil à joindre. refused : la personne n'en veut pas. canceled :
 * abandonné, périmé ou effacé avant de partir.
 */
export type Status = 'queued' | 'sent' | 'grouped' | 'skipped' | 'refused' | 'failed' | 'canceled';

export const PROVIDERS = ['sendgrid', 'microsoft'] as const;

export type Provider = (typeof PROVIDERS)[number];

/** Un appareil Firebase, désigné par son FID ou par un ancien token. */
export type Device = { id: string; isFid: boolean };

export interface NotificationRow {
  id: string;
  app_id: string;
  user_id: string;
  event: string;
  channel: Channel;
  recipient: string | null;
  title: string;
  body: string;
  format: Format;
  button: string | null;
  link: string | null;
  /** La personne peut le refuser. */
  optional: boolean;
  status: Status;
  expires_at: Date | null;
  /** La boîte Microsoft 365 que l'app a choisie. null : l'expéditeur de l'app. */
  sender: string | null;
  /** Ce qui envoie les emails de l'app, quand elle ne choisit pas de boîte. */
  provider: Provider;
  /** Les adresses depuis lesquelles l'app peut écrire par Microsoft 365. */
  senders: string[];
  /** L'email a des pièces jointes. */
  with_files: boolean;
  groupable: boolean;
  group_count: number | null;
  /** Le titre d'un groupe. null si le message ne se regroupe plus. */
  group_title: string | null;
}

export const REFUSED = 'La personne ne veut pas recevoir ces messages';
