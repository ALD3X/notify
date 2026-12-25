import { Injectable } from '@nestjs/common';
import { DelayedError, Job } from 'bullmq';
import { Pool } from 'pg';
import { refused } from '../preference.js';
import { NEXT_DUE } from '../schedule.js';
import { GatherService } from './gather.service.js';
import { type NotificationRow, REFUSED } from './notification.js';
import { StatusService } from './status.service.js';

@Injectable()
export class PendingService {
  constructor(
    private readonly db: Pool,
    private readonly groups: GatherService,
    private readonly statuses: StatusService,
  ) {}

  /**
   * Le message d'un job. null s'il n'y a rien à envoyer : déjà traité, périmé, ou app
   * suspendue. Si les envois sont fermés à cette heure-ci, le job retourne attendre.
   */
  async loadPending(job: Job<{ id: string }>): Promise<NotificationRow | null> {
    const { id } = job.data;
    const { rows } = await this.db.query<
      NotificationRow & { refused: boolean; next_due: Date; closed: boolean }
    >(
      `SELECT n.*, a.email_provider AS provider, a.senders, m.label IS NOT NULL AS optional,
         m.group_title,
         EXISTS (SELECT FROM notification_files f WHERE f.notification_id = n.id) AS with_files,
         ${refused('n.user_id', 'n.channel')} AS refused,
         next.due AS next_due,
         -- Une seconde de marge : les horloges du service et de Postgres diffèrent un peu.
         next.due > now() + interval '1 second' AS closed
       FROM notifications n JOIN apps a ON a.id = n.app_id
       LEFT JOIN messages m ON m.app_id = n.app_id AND m.event = n.event
       CROSS JOIN LATERAL (SELECT ${NEXT_DUE()} AS due) AS next
       WHERE n.id = $1 AND n.channel = $2 AND n.status = 'queued' AND a.paused_at IS NULL`,
      [id, job.queueName],
    );
    const pending = rows[0];
    if (!pending) return null;
    if (pending.refused) {
      // Elle l'a refusé après la demande de l'app, avant la date d'envoi.
      await this.statuses.mark(id, 'refused', 0, REFUSED);
      return null;
    }
    const leaves = pending.closed ? pending.next_due : new Date();
    if (pending.expires_at && pending.expires_at < leaves) {
      await this.statuses.mark(id, 'canceled', 0, 'Périmé avant de pouvoir partir');
      return null;
    }
    if (!pending.closed) return this.groups.gather(pending);
    await this.db.query('UPDATE notifications SET due_at = $2 WHERE id = $1', [id, leaves]);
    await job.moveToDelayed(leaves.getTime(), job.token);
    throw new DelayedError(); // ni un échec, ni un essai de perdu
  }
}
