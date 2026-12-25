import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { Pool } from 'pg';
import { MetricsService } from '../metrics.service.js';
import type { Settled as SettledMessage } from '../metrics/backlog.js';
import { READY_SINCE } from '../schedule.js';
import type { Status } from './notification.js';

/** Ce que devient un message, une fois qu'un worker l'a pris. */
@Injectable()
export class StatusService {
  private readonly log = new Logger('notify');

  constructor(
    private readonly db: Pool,
    private readonly metrics: MetricsService,
  ) {}

  /**
   * via : ce qui a envoyé l'email, si ce n'est pas SendGrid. Pour le serveur de secours, error
   * dit pourquoi.
   */
  async mark(
    id: string,
    status: Status,
    attempts: number,
    error?: string | null,
    via?: string | null,
  ) {
    // SendGrid peut confirmer la livraison pendant qu'on enregistre un échec, et une
    // personne abandonner un message pendant un essai. Un message parti le reste, et un
    // message abandonné ne repart pas.
    const { rows } = await this.db.query<Omit<SettledMessage, 'status'>>(
      `UPDATE notifications n SET status = $2, error = $4,
         attempts = GREATEST(attempts, $3), via = $5,
         sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END
       WHERE id = $1 AND (status = 'queued' OR $2 = 'sent' AND status <> 'sent')
       RETURNING app_id AS app, channel, extract(epoch FROM now() - ${READY_SINCE})::float8 AS waited`,
      [id, status, attempts, error ?? null, via ?? null],
    );
    if (!rows[0]) return;
    if (status === 'queued') this.metrics.retried(rows[0].channel);
    else this.metrics.settled({ ...rows[0], status });
  }

  /** Appelé par les workers à chaque échec, qu'il reste des essais ou non. */
  async recordFailure(job: Job<{ id: string }> | undefined, err: Error) {
    if (!job) return;
    // finishedOn n'est rempli que si BullMQ ne réessaiera plus.
    const status = job.finishedOn ? 'failed' : 'queued';
    this.log.warn(`${job.queueName} ${job.id} ${status} : ${err.message}`);
    await this.mark(job.data.id, status, job.attemptsMade, err.message).catch((e) =>
      this.log.error(e),
    );
  }
}
