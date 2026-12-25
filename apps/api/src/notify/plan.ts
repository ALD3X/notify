import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Template } from '../fill.js';
import { NotifyDto } from './notify.dto.js';
import { allows } from '../sender.js';
import type { Provider } from './notification.js';

export interface Planned extends Template {
  paused: boolean;
  limit: number | null;
  anytime: boolean;
  dueAt: Date;
  /** Il attend ceux qui le suivent, pour partir en un seul message. */
  groupable: boolean;
  senders: string[];
  provider: Provider;
  /** Le service est relié à Microsoft 365. */
  microsoft: boolean;
}

/** Ce qu'une demande dit pour toutes les personnes. */
export type CommonInput = Pick<NotifyDto, 'event' | 'from' | 'ttl' | 'sendAt' | 'attachments'>;

export const YEAR = 366 * 86_400_000;

export function readDate(iso: string): Date {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new BadRequestException("sendAt n'est pas une date");
  if (date.getTime() > Date.now() + YEAR) {
    throw new BadRequestException("sendAt est dans plus d'un an");
  }
  return date;
}

/** La boîte d'où l'app veut écrire, si elle en a le droit. */
export function readSender(appId: string, from: string, { senders, microsoft }: Planned): string {
  // En simulation, rien ne part : une app se développe sans compte Microsoft.
  if (!microsoft && process.env.DRY_RUN !== 'true') {
    throw new ConflictException(
      "« from » écrit par Microsoft 365, auquel le service de notifications n'est pas relié",
    );
  }
  const sender = from.toLowerCase();
  if (!allows(senders, sender)) {
    throw new ForbiddenException(`L'app « ${appId} » n'a pas le droit d'écrire depuis ${sender}`);
  }
  return sender;
}
