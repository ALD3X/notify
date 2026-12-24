import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { Pool } from 'pg';
import { type Channel, NotifyService } from './notify.service.js';

const MINUTE = 60_000;

@Injectable()
export class MaintenanceService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly log = new Logger('maintenance');
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly db: Pool,
    private readonly notify: NotifyService,
  ) {}

  onApplicationBootstrap() {
    const every = (ms: number, task: () => Promise<void>) =>
      setInterval(() => task().catch((e) => this.log.error(e)), ms);
    this.timers = [
      every(MINUTE, () => this.requeue()),
      every(60 * MINUTE, () => this.purge()),
    ];
  }

  onModuleDestroy() {
    this.timers.forEach(clearInterval);
  }

  /** Remet en file ce que Redis a perdu ou n'a pas pu recevoir. */
  async requeue() {
    const { rows } = await this.db.query<{ id: string; channel: Channel }>(
      `SELECT id, channel FROM notifications
       WHERE status = 'queued' AND created_at < now() - interval '2 minutes'
       ORDER BY created_at LIMIT 1000`,
    );
    for (const channel of ['email', 'push'] as const) {
      const ids = rows.filter((r) => r.channel === channel).map((r) => r.id);
      if (ids.length) await this.notify.enqueue(channel, ids);
    }
  }

  /** Efface le contenu des anciens messages. Les lignes restent pour les stats. */
  async purge() {
    const days = Number(process.env.CONTENT_RETENTION_DAYS ?? 30);
    await this.db.query(
      `UPDATE notifications SET recipient = NULL, title = '', body = '', data = '{}'
       WHERE status <> 'queued' AND body <> ''
         AND created_at < now() - make_interval(days => $1)`,
      [days],
    );
    await this.db.query('DELETE FROM sessions WHERE expires_at < now()');
    await this.db.query(
      `DELETE FROM login_attempts WHERE at < now() - interval '1 day'`,
    );
    await this.db.query(`DELETE FROM alerts WHERE resolved_at < now() - interval '1 year'`);
  }
}
