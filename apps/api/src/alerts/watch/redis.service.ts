import { setTimeout as sleep } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { Problem } from '../alert.js';

@Injectable()
export class RedisCheck {
  constructor(@InjectQueue('email') private readonly queue: Queue) {}

  async redis(): Promise<Problem[]> {
    // Sans Redis, une commande attend son retour au lieu d'échouer, d'où la limite de temps.
    const answer = this.queue.isPaused().then(() => null, (e: Error) => e.message);
    const problem = await Promise.race([
      answer,
      sleep(3_000, 'pas de réponse en 3 secondes', { ref: false }),
    ]);
    if (!problem) return [];
    return [
      {
        app: null,
        key: 'redis',
        level: 'critical',
        title: 'Redis ne répond pas',
        detail: `Les messages demandés par les apps sont gardés et partiront à son retour. Détail : ${problem}.`,
      },
    ];
  }
}
