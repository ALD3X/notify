/** inbox : la cloche, dans l'app elle-même. */
export type Channel = 'email' | 'push' | 'inbox';

/**
 * grouped : réuni avec d'autres dans un seul message. skipped : aucun appareil à joindre. refused : la personne n'en veut pas. canceled :
 * abandonné, périmé ou effacé avant de partir.
 */
export type SendStatus =
  | 'queued'
  | 'sent'
  | 'grouped'
  | 'skipped'
  | 'refused'
  | 'failed'
  | 'canceled';

/** Une ligne du journal. Le contenu du message n'y figure pas. */
export interface Send {
  id: string;
  app: string;
  event: string;
  channel: Channel;
  userId: string;
  recipient: string | null;
  status: SendStatus;
  error: string | null;
  attempts: number;
  createdAt: string;
  /** Quand une personne l'a renvoyé, après un échec. */
  queuedAt: string | null;
  /** Date d'envoi demandée par l'app. */
  sendAt: string | null;
  /** Quand il peut partir, d'après cette date et les horaires de l'app. */
  dueAt: string | null;
  /** Attend encore cette date. */
  planned: boolean;
  sentAt: string | null;
  deliveredAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  complainedAt: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  /** Lu dans la cloche. */
  readAt: string | null;
  /** smtp : parti par le serveur de secours, et error dit pourquoi. null : par SendGrid. */
  via: 'smtp' | 'microsoft' | null;
  /** La boîte Microsoft 365 que l'app a choisie, au lieu de son expéditeur. */
  sender: string | null;
  /** Il attend ceux qui le suivent, pour partir en un seul message. */
  groupable: boolean;
  /** Le nombre de messages qu'il réunit. */
  groupCount: number | null;
  /** Les noms de ses pièces jointes. */
  files: string[] | null;
  /** En échec, avec un contenu qui existe encore. */
  resendable: boolean;
}
