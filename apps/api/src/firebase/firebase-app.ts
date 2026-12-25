import { BadRequestException } from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';
import type { Platform } from '../firebase-project.js';

export interface FirebaseApp {
  platform: Platform;
  identifier: string;
  /** Le contenu du fichier à mettre dans l'app. */
  config: string;
}

/** Une clé absente ou illisible est une erreur à montrer, pas une panne. */
export function shown(e: unknown): never {
  throw e instanceof UnrecoverableError ? new BadRequestException(e.message) : e;
}
