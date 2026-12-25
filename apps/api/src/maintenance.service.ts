import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import { CHANNELS } from './notify/notification.js';
import { QueueService } from './notify/queue.service.js';
import { RequeueService } from './notify/requeue.service.js';
import { RekeyService } from './rekey.service.js';
import { MINUTE } from './time.js';

/** Le temps qu'une mise à jour remplace les anciens serveurs, qui n'ont pas la nouvelle clé. */
export const REKEY_AFTER = 5 * MINUTE;

@Injectable()
export class MaintenanceService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly log = new Logger('maintenance');
  private timers: NodeJS.Timeout[] = [];
  private rekeyAt?: NodeJS.Timeout;

  constructor(
    private readonly db: Pool,
    private readonly queues: QueueService,
    private readonly requeues: RequeueService,
    private readonly keys: RekeyService,
  ) {}

  onApplicationBootstrap() {
    const every = (ms: number, task: () => Promise<void>) =>
      setInterval(() => task().catch((e) => this.log.error(e)), ms);
    this.timers = [
      every(MINUTE, () => this.requeue()),
      every(60 * MINUTE, () => this.purge()),
    ];
    if (process.env.ENCRYPTION_KEY_OLD) {
      this.rekeyAt = setTimeout(() => this.keys.rekey().catch((e) => this.log.error(e)), REKEY_AFTER);
    }
  }

  onModuleDestroy() {
    clearTimeout(this.rekeyAt);
    this.timers.forEach(clearInterval);
  }

  /** Remet en file ce que Redis a perdu ou n'a pas pu recevoir. */
  async requeue() {
    for (const channel of CHANNELS) {
      // Compté en premier : un message qui part entre-temps ne passe pas pour perdu.
      const known = await this.queues.known(channel);
      if (known === null) continue;
      const { rows } = await this.db.query<{ lost: boolean }>(
        `SELECT count(*) > $2 AND bool_or(
           COALESCE(n.queued_at, n.created_at) < now() - interval '2 minutes') AS lost
         FROM notifications n JOIN apps a ON a.id = n.app_id
         WHERE n.channel = $1 AND n.status = 'queued' AND a.paused_at IS NULL`,
        [channel, known],
      );
      if (rows[0].lost) return this.requeues.enqueueWaiting();
    }
  }

  /** Efface le contenu des anciens messages. Les lignes restent pour les stats. */
  async purge() {
    const days = Number(process.env.CONTENT_RETENTION_DAYS ?? 30);
    await this.db.query(
      `UPDATE notifications
       SET recipient = NULL, sender = NULL, title = '', body = '', button = NULL, link = NULL,
         data = '{}'
       WHERE status <> 'queued' AND body <> ''
         AND created_at < now() - make_interval(days => $1)`,
      [days],
    );
    // Un email parti n'a plus besoin de ses fichiers : le journal n'en garde que le nom. Une
    // heure de marge pour ceux qu'une demande est en train d'enregistrer.
    await this.db.query(
      `DELETE FROM files f WHERE created_at < now() - interval '1 hour' AND NOT EXISTS (
         SELECT FROM notification_files nf JOIN notifications n ON n.id = nf.notification_id
         WHERE nf.file_id = f.id AND (n.status = 'queued' OR n.status = 'failed' AND n.body <> ''))`,
    );
    await this.db.query('DELETE FROM sessions WHERE expires_at < now()');
    await this.db.query(
      `DELETE FROM login_attempts WHERE at < now() - interval '1 day'`,
    );
    await this.db.query(`DELETE FROM alerts WHERE resolved_at < now() - interval '1 year'`);
    // Des adresses de personnes, dont le rythme ne dit plus rien.
    await this.db.query('DELETE FROM mailboxes WHERE next_at < now()');
  }
}
