import type { Channel, Status } from './notification.js';

/** Ce que l'app reçoit pour chaque canal du message. */
export interface Accepted {
  channel: Channel;
  id?: string;
  status: Status;
  /** Quand il partira, s'il attend une date ou l'ouverture des envois. */
  dueAt?: Date;
}

export interface Recipient {
  userId: string;
  email?: string;
  data?: Record<string, unknown>;
  /** Unique : un appel rejoué retrouve le même message. */
  key: string;
}
