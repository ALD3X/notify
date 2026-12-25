import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { Pool } from 'pg';
import { AlertsService } from './alerts/alerts.service.js';
import { alone, LOCKS } from './db.js';
import { CHANNELS, NotifyService } from './notify.service.js';
import { rekey } from './rekey.js';

const MINUTE = 60_000;
/** Le temps qu'une mise à jour remplace les anciens serveurs, qui n'ont pas la nouvelle clé. */
const REKEY_AFTER = 5 * MINUTE;

@Injectable()
export class MaintenanceService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly log = new Logger('maintenance');
  private timers: NodeJS.Timeout[] = [];
  private rekeyAt?: NodeJS.Timeout;

  constructor(
    private readonly db: Pool,
    private readonly notify: NotifyService,
    private readonly alerts: AlertsService,
  ) {}

  onApplicationBootstrap() {
    const every = (ms: number, task: () => Promise<void>) =>
      setInterval(() => task().catch((e) => this.log.error(e)), ms);
    this.timers = [
      every(MINUTE, () => this.requeue()),
      every(60 * MINUTE, () => this.purge()),
    ];
    if (process.env.ENCRYPTION_KEY_OLD) {
      this.rekeyAt = setTimeout(() => this.rekey().catch((e) => this.log.error(e)), REKEY_AFTER);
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
      const known = await this.notify.known(channel);
      if (known === null) continue;
      const { rows } = await this.db.query<{ lost: boolean }>(
        `SELECT count(*) > $2 AND bool_or(
           COALESCE(n.queued_at, n.created_at) < now() - interval '2 minutes') AS lost
         FROM notifications n JOIN apps a ON a.id = n.app_id
         WHERE n.channel = $1 AND n.status = 'queued' AND a.paused_at IS NULL`,
        [channel, known],
      );
      if (rows[0].lost) return this.notify.enqueueWaiting();
    }
  }

  /** Une nouvelle clé de chiffrement : tout ce que l'ancienne protégeait passe à celle-ci. */
  async rekey() {
    await alone(this.db, LOCKS.rekey, async () => {
      const { changed, lost } = await rekey(this.db);
      if (lost.length) {
        await this.alerts.found({
          app: null,
          key: 'rekey',
          level: 'error',
          title: 'Des secrets sont illisibles avec les deux clés de chiffrement',
          detail: `À déposer de nouveau dans le dashboard : ${lost.join(', ')}. Vérifiez aussi ENCRYPTION_KEY_OLD.`,
        });
      } else if (changed) {
        await this.alerts.found({
          app: null,
          key: 'rekey',
          level: 'log',
          title: 'Les secrets utilisent la nouvelle clé de chiffrement',
          detail: `${changed} rechiffrés. Retirez ENCRYPTION_KEY_OLD des variables de l'API, puis détruisez l'ancienne clé.`,
        });
      }
      this.log.log(`Secrets rechiffrés : ${changed}${lost.length ? `, illisibles : ${lost.join(', ')}` : ''}`);
    });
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
    await this.db.query('DELETE FROM login_challenges WHERE expires_at < now()');
    await this.db.query(
      `DELETE FROM login_attempts WHERE at < now() - interval '1 day'`,
    );
    await this.db.query(`DELETE FROM alerts WHERE resolved_at < now() - interval '1 year'`);
    // Des adresses de personnes, dont le rythme ne dit plus rien.
    await this.db.query('DELETE FROM mailboxes WHERE next_at < now()');
  }
}
