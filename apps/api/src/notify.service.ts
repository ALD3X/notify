import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import {
  HttpException,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { Pool } from 'pg';
import { AlertsService } from './alerts/alerts.service.js';
import { transaction } from './db.js';
import type { NotifyDto } from './notify.controller.js';
import { blanks, render } from './render.js';

export type Channel = 'email' | 'push';
/** skipped : aucun appareil à joindre. canceled : abandonné, périmé ou effacé avant de partir. */
export type Status = 'queued' | 'sent' | 'skipped' | 'failed' | 'canceled';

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
  expires_at: Date | null;
}

/** Un message à mettre en file, et le nombre de messages que son app y a déjà. */
interface Waiting {
  id: string;
  rank: number;
}

const COUNTED = 2_000; // au-delà, une app est de toute façon en queue de file
const MAX_WAITING = 100_000; // d'une app suspendue. Ensuite, l'API refuse

/**
 * Plus une app a de messages en attente, plus les suivants passent tard : un envoi en
 * masse ne retarde pas les autres apps. BullMQ traite d'abord les plus petits nombres.
 */
const priority = (rank: number) => 1 + Math.floor(Math.min(rank, 1_000_000) / 20);

@Injectable()
export class NotifyService {
  private readonly log = new Logger('notify');

  constructor(
    private readonly db: Pool,
    @InjectQueue('email') private readonly emailQueue: Queue,
    @InjectQueue('push') private readonly pushQueue: Queue,
    private readonly alerts: AlertsService,
  ) {}

  async notify(appId: string, dto: NotifyDto) {
    const { rows: templates } = await this.db.query<{
      channel: Channel;
      title: string;
      body: string;
      paused: boolean;
      limit: number | null;
    }>(
      `SELECT t.channel, t.title, t.body, a.paused_at IS NOT NULL AS paused,
         a.hourly_limit AS "limit"
       FROM templates t JOIN apps a ON a.id = t.app_id
       WHERE t.app_id = $1 AND t.event = $2`,
      [appId, dto.event],
    );
    if (!templates.length) {
      throw new UnprocessableEntityException(
        `Aucun message n'est écrit pour l'événement « ${dto.event} »`,
      );
    }
    const { paused, limit } = templates[0];
    if (paused) await this.refuseFlood(appId);

    const data = dto.data ?? {};
    const absent = new Set<string>();
    const result: { channel: Channel; id?: string; status: Status }[] = [];

    for (const t of templates) {
      if (t.channel === 'email' && !dto.email) {
        result.push({ channel: t.channel, status: 'skipped' });
        continue;
      }
      blanks(`${t.title} ${t.body}`, data).forEach((name) => absent.add(name));

      // En cas de doublon, on récupère la ligne existante au lieu d'en créer une.
      const { rows } = await this.db.query<{ id: string; status: Status; waiting: number }>(
        `INSERT INTO notifications
           (app_id, user_id, event, channel, idempotency_key, recipient, title, body, data,
            expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + make_interval(secs => $10))
         ON CONFLICT (app_id, idempotency_key, channel)
           DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
         RETURNING id, status, (
           SELECT count(*)::int FROM (
             SELECT FROM notifications q
             WHERE q.app_id = $1 AND q.channel = $4 AND q.status = 'queued' LIMIT ${COUNTED}
           ) AS w
         ) AS waiting`,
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
          dto.ttl ?? null,
        ],
      );
      const { id, status, waiting } = rows[0];
      if (status === 'queued' && !paused) {
        await this.enqueue(t.channel, [{ id, rank: waiting }]);
      }
      result.push({ channel: t.channel, id, status });
    }
    if (absent.size) {
      const names = [...absent].map((name) => `« ${name} »`).join(', ');
      await this.alerts.found({
        app: appId,
        key: 'blanks',
        level: 'warn',
        title: 'Des messages partent avec des blancs',
        detail: `« ${dto.event} » utilise ${names}, que l'app ne donne pas dans data. Complétez l'appel dans l'app, ou corrigez le message.`,
      });
    }
    if (limit && !paused) {
      // Les messages sont acceptés : un souci ici ne doit pas faire croire le contraire.
      await this.checkLimit(appId, limit).catch((e) => this.log.error(e));
    }
    return result;
  }

  /**
   * Au-delà de sa limite, l'app est suspendue. Rien n'est refusé ni perdu : ses messages
   * attendent qu'une personne décide.
   */
  private async checkLimit(appId: string, limit: number) {
    const { rowCount } = await this.db.query(
      `UPDATE apps a SET paused_at = now(), paused_by = NULL
       WHERE id = $1 AND paused_at IS NULL AND $2::bigint < (
         SELECT count(*) FROM (
           SELECT FROM notifications n
           WHERE n.app_id = $1 AND n.created_at > GREATEST(now() - interval '1 hour', a.resumed_at)
           LIMIT $2::bigint + 1
         ) AS sent)`,
      [appId, limit],
    );
    if (!rowCount) return;
    await this.alerts.found({
      app: appId,
      key: 'limit',
      level: 'critical',
      title: 'Envois suspendus : la limite est dépassée',
      detail: `Plus de ${limit} messages en une heure. Les suivants attendent. Selon la cause, reprenez les envois, relevez la limite ou abandonnez ces messages.`,
    });
  }

  /** Une app suspendue qui s'emballe ne doit pas remplir la base. */
  private async refuseFlood(appId: string) {
    const { rows } = await this.db.query<{ full: boolean }>(
      `SELECT count(*) = $2 AS full FROM (
         SELECT FROM notifications WHERE app_id = $1 AND status = 'queued' LIMIT $2
       ) AS waiting`,
      [appId, MAX_WAITING],
    );
    if (rows[0].full) {
      throw new HttpException(
        `Les envois de « ${appId} » sont suspendus, et trop de messages attendent déjà`,
        429,
      );
    }
  }

  private queue(channel: Channel) {
    return channel === 'email' ? this.emailQueue : this.pushQueue;
  }

  /**
   * Met des notifications en file. BullMQ ignore celles qui y sont déjà (jobId = id).
   * Si Redis ne répond pas en 2 s, on n'attend pas plus : elles sont enregistrées
   * dans Postgres et MaintenanceService les remettra en file.
   */
  async enqueue(channel: Channel, messages: Waiting[]) {
    const added = this.queue(channel)
      .addBulk(
        messages.map(({ id, rank }) => ({
          name: channel,
          data: { id },
          opts: { jobId: id, priority: priority(rank) },
        })),
      )
      .catch((e) => this.log.warn(`Mise en file différée : ${e.message}`));
    await Promise.race([added, sleep(2_000, undefined, { ref: false })]);
  }

  /**
   * Remet en file les messages qui attendent dans Postgres : ceux d'une app, après une
   * reprise, ou tous ceux qui attendent depuis deux minutes, si Redis les a perdus.
   */
  async enqueueWaiting(appId?: string) {
    const ranks = new Map<string, number>(); // par app et par canal
    for (let after: { at: string; id: string } | undefined; ; ) {
      // La date reste en texte : en JavaScript, elle perdrait ses microsecondes.
      const { rows } = await this.db.query<{ id: string; app: string; channel: Channel; at: string }>(
        `SELECT n.id, n.app_id AS app, n.channel, n.created_at::text AS at
         FROM notifications n JOIN apps a ON a.id = n.app_id
         WHERE n.status = 'queued' AND a.paused_at IS NULL
           AND ($1::text IS NULL AND COALESCE(n.queued_at, n.created_at) < now() - interval '2 minutes'
             OR n.app_id = $1)
           AND ($2::timestamptz IS NULL OR (n.created_at, n.id) > ($2, $3::uuid))
         ORDER BY n.created_at, n.id LIMIT 1000`,
        [appId ?? null, after?.at ?? null, after?.id ?? null],
      );
      for (const channel of ['email', 'push'] as const) {
        const messages = rows
          .filter((row) => row.channel === channel)
          .map(({ id, app }) => {
            const rank = ranks.get(app + channel) ?? 0;
            ranks.set(app + channel, rank + 1);
            return { id, rank };
          });
        if (messages.length) await this.enqueue(channel, messages);
      }
      if (rows.length < 1_000) return;
      after = rows.at(-1);
    }
  }

  /** Oublie un essai précédent : BullMQ refuserait sinon un message qu'il connaît déjà. */
  async dropJobs(channel: Channel, ids: string[]) {
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100).map((id) => this.queue(channel).remove(id));
      await Promise.race([
        Promise.allSettled(batch),
        sleep(2_000, undefined, { ref: false }),
      ]);
    }
  }

  /** Combien de messages Redis connaît. null s'il ne répond pas. */
  async known(channel: Channel): Promise<number | null> {
    const counts = this.queue(channel)
      .getJobCounts('waiting', 'prioritized', 'delayed', 'active')
      .then((c) => Object.values(c).reduce((sum, n) => sum + n, 0))
      .catch(() => null);
    return Promise.race([counts, sleep(2_000, null, { ref: false })]);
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

  /** Renvoie null s'il n'y a rien à envoyer : déjà traitée, périmée, ou app suspendue. */
  async loadPending(id: string): Promise<NotificationRow | null> {
    const { rows } = await this.db.query<NotificationRow>(
      `SELECT n.*, a.email_from FROM notifications n
       JOIN apps a ON a.id = n.app_id
       WHERE n.id = $1 AND n.status = 'queued' AND a.paused_at IS NULL`,
      [id],
    );
    const pending = rows[0];
    if (!pending) return null;
    if (pending.expires_at && pending.expires_at < new Date()) {
      await this.mark(id, 'canceled', 0, 'Périmé avant de pouvoir partir');
      return null;
    }
    return pending;
  }

  /**
   * Efface tout ce qui désigne un utilisateur. Les envois restent dans les statistiques,
   * sous un nom qui ne mène plus à personne.
   */
  async forgetUser(appId: string, userId: string) {
    await transaction(this.db, async (tx) => {
      await tx.query('DELETE FROM device_tokens WHERE app_id = $1 AND user_id = $2', [
        appId,
        userId,
      ]);
      await tx.query(
        `UPDATE notifications SET user_id = $3, recipient = NULL, title = '', body = '',
           data = '{}', idempotency_key = 'effacé:' || id,
           error = CASE WHEN status = 'queued' THEN 'Utilisateur effacé avant l''envoi' ELSE error END,
           status = CASE WHEN status = 'queued' THEN 'canceled' ELSE status END
         WHERE app_id = $1 AND user_id = $2`,
        [appId, userId, `effacé-${randomUUID().slice(0, 8)}`],
      );
    });
  }

  async mark(id: string, status: Status, attempts: number, error?: string) {
    // SendGrid peut confirmer la livraison pendant qu'on enregistre un échec, et une
    // personne abandonner un message pendant un essai. Un message parti le reste, et un
    // message abandonné ne repart pas.
    await this.db.query(
      `UPDATE notifications SET status = $2, error = $4,
         attempts = GREATEST(attempts, $3),
         sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END
       WHERE id = $1 AND (status = 'queued' OR $2 = 'sent' AND status <> 'sent')`,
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
