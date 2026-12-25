import { BadRequestException } from '@nestjs/common';
import type { Notice } from './describe.js';

/** Ce que reçoit une personne qui essaie un moyen d'alerte. */
export const example = (email: string): Notice => ({
  id: '',
  kind: 'opened',
  app: null,
  level: 'log',
  title: 'Ceci est un essai',
  detail: `Demandé par ${email}. Les prochaines alertes arriveront comme ce message.`,
  count: 1,
  openedAt: new Date(),
  resolvedAt: null,
  resolvedBy: null,
});

/** Pourquoi l'essai n'est pas parti, prêt à afficher. */
export const shown = (sending: Promise<unknown>) =>
  sending.catch((e: Error) => {
    throw new BadRequestException(`L'essai n'est pas parti : ${e.message}.`);
  });
