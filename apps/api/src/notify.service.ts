import { setTimeout as sleep } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import {
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { Pool } from 'pg';
import type { NotifyDto } from './notify.controller.js';
import { render } from './render.js';

export type Channel = 'email' | 'push';
export type Status = 'queued' | 'sent' | 'skipped' | 'failed';

/** Un appareil Firebase, désigné par son FID ou par un ancien token. */
export type Device = { id: string; isFid: boolean };

export interface NotificationRow {
  id: string;
  app_id: string;
  user_id: string;
  event: string;
  recipient: string | null;
  title: string;
  body: string;
  status: Status;
  email_from: string;
}

@Injectable()
export class NotifyService {
  private readonly log = new Logger('notify');

  constructor(
    private readonly db: Pool,
    @InjectQueue('email') private readonly emailQueue: Queue,
    @InjectQueue('push') private readonly pushQueue: Queue,
  ) {}

  async notify(appId: string, dto: NotifyDto) {
    const { rows: templates } = await this.db.query<{
      channel: Channel;
      title: string;
      body: string;
    }>(
      'SELECT channel, title, body FROM templates WHERE app_id = $1 AND event = $2',
      [appId, dto.event],
    );
    if (!templates.length) {
      throw new UnprocessableEntityException(
        `Aucun message n'est écrit pour l'événement « ${dto.event} »`,
      );
    }

    const data = dto.data ?? {};
    const result: { channel: Channel; id?: string; status: Status }[] = [];

    for (const t of templates) {
      if (t.channel === 'email' && !dto.email) {
        result.push({ channel: t.channel, status: 'skipped' });
        continue;
      }

      // En cas de doublon, on récupère la ligne existante au lieu d'en créer une.
      const { rows } = await this.db.query<{ id: string; status: Status }>(
        `INSERT INTO notifications
           (app_id, user_id, event, channel, idempotency_key, recipient, title, body, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (app_id, idempotency_key, channel)
           DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
         RETURNING id, status`,
        [
          appId,
          dto.userId,
          dto.event,
          t.channel,
          dto.idempotencyKey,
          t.channel === 'email' ? dto.email : null,
          render(t.title, data),
          render(t.body, data, t.channel === 'email'),
          JSON.stringify(data),
        ],
      );
      const { id, status } = rows[0];
      if (status === 'queued') await this.enqueue(t.channel, [id]);
      result.push({ channel: t.channel, id, status });
    }
    return result;
  }

  /**
   * Met des notifications en file. BullMQ ignore celles qui y sont déjà (jobId = id).
   * Si Redis ne répond pas en 2 s, on n'attend pas plus : elles sont enregistrées
   * dans Postgres et MaintenanceService les remettra en file.
   */
  async enqueue(channel: Channel, ids: string[]) {
    const queue = channel === 'email' ? this.emailQueue : this.pushQueue;
    const added = queue
      .addBulk(
        ids.map((id) => ({ name: channel, data: { id }, opts: { jobId: id } })),
      )
      .catch((e) => this.log.warn(`Mise en file différée : ${e.message}`));
    await Promise.race([added, sleep(2_000, undefined, { ref: false })]);
  }

  async addDevice(appId: string, userId: string, device: Device) {
    // Un téléphone qui change de compte est rattaché au nouvel utilisateur.
    await this.db.query(
      `INSERT INTO device_tokens (app_id, token, is_fid, user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (app_id, token) DO UPDATE
         SET user_id = EXCLUDED.user_id, is_fid = EXCLUDED.is_fid, updated_at = now()`,
      [appId, device.id, device.isFid, userId],
    );
  }

  async removeDevices(appId: string, ids: string[]) {
    await this.db.query(
      'DELETE FROM device_tokens WHERE app_id = $1 AND token = ANY($2)',
      [appId, ids],
    );
  }

  async devicesOf(appId: string, userId: string): Promise<Device[]> {
    const { rows } = await this.db.query<Device>(
      `SELECT token AS id, is_fid AS "isFid" FROM device_tokens
       WHERE app_id = $1 AND user_id = $2`,
      [appId, userId],
    );
    return rows;
  }

  /** Renvoie null si la notification a déjà été traitée. */
  async loadPending(id: string): Promise<NotificationRow | null> {
    const { rows } = await this.db.query<NotificationRow>(
      `SELECT n.*, a.email_from FROM notifications n
       JOIN apps a ON a.id = n.app_id
       WHERE n.id = $1 AND n.status = 'queued'`,
      [id],
    );
    return rows[0] ?? null;
  }

  async mark(id: string, status: Status, attempts: number, error?: string) {
    // SendGrid peut confirmer la livraison pendant qu'on enregistre un échec :
    // un message envoyé le reste.
    await this.db.query(
      `UPDATE notifications SET status = $2, error = $4,
         attempts = GREATEST(attempts, $3),
         sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END
       WHERE id = $1 AND status <> 'sent'`,
      [id, status, attempts, error ?? null],
    );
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
