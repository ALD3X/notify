import { BadRequestException } from '@nestjs/common';
import { MailError } from '../mail-error.js';

/** Pour le dashboard : la cause, prête à afficher. */
export function refuse(e: unknown): never {
  if (e instanceof MailError) throw new BadRequestException(`${e.message}.`);
  throw e;
}
