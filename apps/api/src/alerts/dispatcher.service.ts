import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Pool } from 'pg';
import { alone, LOCKS } from '../db.js';
import { AlertDelivery } from './delivery.service.js';
import { AlertPlanner } from './planner.service.js';

export const EVERY = 15_000;

/**
 * Prévient les bonnes personnes. Les règles sont comparées aux alertes ouvertes à chaque
 * passage, sans rien garder en mémoire : un redémarrage n'oublie ni alerte ni relance.
 */
@Injectable()
export class AlertDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('alerts');
  private timer?: NodeJS.Timeout;
  private soon?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly db: Pool,
    private readonly delivery: AlertDelivery,
    private readonly planner: AlertPlanner,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => this.tick(), EVERY);
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    clearTimeout(this.soon);
    await this.running;
  }

  /** Une alerte vient de s'ouvrir ou de changer. L'instant d'attente en regroupe plusieurs. */
  wake() {
    this.soon ??= setTimeout(() => {
      this.soon = undefined;
      this.tick();
    }, 1_000);
  }

  private tick() {
    this.running ??= this.run()
      .catch((e) => this.log.error(e))
      .finally(() => (this.running = undefined));
  }

  async run() {
    await alone(this.db, LOCKS.dispatch, async () => {
      await this.planner.plan();
      await this.delivery.deliver();
    });
  }
}
