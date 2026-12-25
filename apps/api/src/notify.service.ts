import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DelayedError, Job, Queue } from 'bullmq';
import { Pool } from 'pg';
import { AlertsService } from './alerts/alerts.service.js';
import { transaction } from './db.js';
import type { Format } from './email.js';
import { fill, missing, type Template } from './fill.js';
import type { NotifyDto } from './notify.controller.js';
import { refused } from './preferences.service.js';
import { variables } from './render.js';
import { NEXT_DUE, opening } from './schedule.js';
import { allows } from './sender.js';

/** inbox : la cloche, dans l'app elle-même. */
export const CHANNELS = ['email', 'push', 'inbox'] as const;
export type Channel = (typeof CHANNELS)[number];
/**
 * skipped : aucun appareil à joindre. refused : la personne n'en veut pas. canceled :
 * abandonné, périmé ou effacé avant de partir.
 */
export type Status = 'queued' | 'sent' | 'skipped' | 'refused' | 'failed' | 'canceled';

export const PROVIDERS = ['sendgrid', 'microsoft'] as const;
export type Provider = (typeof PROVIDERS)[number];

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
  format: Format;
  button: string | null;
  link: string | null;
  /** La personne peut le refuser. */
  optional: boolean;
  status: Status;
  expires_at: Date | null;
  /** La boîte Microsoft 365 que l'app a choisie. null : l'expéditeur de l'app. */
  sender: string | null;
  /** Ce qui envoie les emails de l'app, quand elle ne choisit pas de boîte. */
  provider: Provider;
  /** Les adresses depuis lesquelles l'app peut écrire par Microsoft 365. */
  senders: string[];
}

/** Un message à mettre en file, et le nombre de messages que son app y a déjà. */
export interface Waiting {
  id: string;
  rank: number;
  /** Pas avant cette date. */
  dueAt?: Date | null;
}

interface Planned extends Template {
  paused: boolean;
  limit: number | null;
  anytime: boolean;
  refused: boolean;
  dueAt: Date;
  senders: string[];
  /** Le service est relié à Microsoft 365. */
  microsoft: boolean;
}

/** Ce que l'app reçoit pour chaque canal du message. */
interface Accepted {
  channel: Channel;
  id?: string;
  status: Status;
  /** Quand il partira, s'il attend une date ou l'ouverture des envois. */
  dueAt?: Date;
}

const REFUSED = 'La personne ne veut pas recevoir ces messages';
const COUNTED = 2_000; // au-delà, une app est de toute façon en queue de file
const MAX_WAITING = 100_000; // d'une app suspendue. Ensuite, l'API refuse

/**
 * Plus une app a de messages en attente, plus les suivants passent tard : un envoi en
 * masse ne retarde pas les autres apps. BullMQ traite d'abord les plus petits nombres.
 */
const priority = (rank: number) => 1 + Math.floor(Math.min(rank, 1_000_000) / 20);

const YEAR = 366 * 86_400_000;

function readDate(iso: string): Date {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new BadRequestException("sendAt n'est pas une date");
  if (date.getTime() > Date.now() + YEAR) {
    throw new BadRequestException("sendAt est dans plus d'un an");
  }
  return date;
}

/** La boîte d'où l'app veut écrire, si elle en a le droit. */
function readSender(appId: string, from: string, { senders, microsoft }: Planned): string {
  // En simulation, rien ne part : une app se développe sans compte Microsoft.
  if (!microsoft && process.env.DRY_RUN !== 'true') {
    throw new ConflictException(
      "« from » écrit par Microsoft 365, auquel le service de notifications n'est pas relié",
    );
  }
  const sender = from.toLowerCase();
  if (!allows(senders, sender)) {
    throw new ForbiddenException(`L'app « ${appId} » n'a pas le droit d'écrire depuis ${sender}`);
  }
  return sender;
}

@Injectable()
export class NotifyService {
  private readonly log = new Logger('notify');

  constructor(
    private readonly db: Pool,
    @InjectQueue('email') private readonly emailQueue: Queue,
    @InjectQueue('push') private readonly pushQueue: Queue,
    @InjectQueue('inbox') private readonly inboxQueue: Queue,
    private readonly alerts: AlertsService,
  ) {}

  /** urgent : un essai depuis le dashboard, qui n'attend pas l'ouverture des envois. */
  async notify(appId: string, dto: NotifyDto, urgent = false): Promise<Accepted[]> {
    const sendAt = dto.sendAt ? readDate(dto.sendAt) : null;
    const { rows: templates } = await this.db.query<Planned>(
      `SELECT t.channel, t.title, t.body, t.format, t.button, m.link, a.paused_at IS NOT NULL AS paused,
         a.hourly_limit AS "limit", a.senders, EXISTS (SELECT FROM microsoft) AS microsoft,
         o.anytime, ${refused('$5', 't.channel')} AS refused,
         CASE WHEN o.anytime THEN o.at ELSE ${opening('o.at')} END AS "dueAt"
       FROM templates t JOIN apps a ON a.id = t.app_id
       LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       CROSS JOIN LATERAL (
         SELECT GREATEST(now(), $3::timestamptz) AS at,
           -- La cloche ne dérange personne : elle n'a pas d'horaires.
           $4 OR COALESCE(m.anytime, false) OR t.channel = 'inbox' AS anytime
       ) AS o
       WHERE t.app_id = $1 AND t.event = $2`,
      [appId, dto.event, sendAt, urgent, dto.userId],
    );
    if (!templates.length) {
      throw new UnprocessableEntityException(
        `Aucun message n'est écrit pour l'événement « ${dto.event} »`,
      );
    }
    const sender = dto.from ? readSender(appId, dto.from, templates[0]) : null;
    const { paused, limit } = templates[0];
    if (paused) await this.refuseFlood(appId);

    const data = dto.data ?? {};
    const blanks = new Set<string>();
    const result: Accepted[] = [];

    for (const t of templates) {
      if (t.channel === 'email' && !dto.email) {
        result.push({ channel: t.channel, status: 'skipped' });
        continue;
      }
      missing(t, data).forEach((name) => blanks.add(name));
      const { title, body, format, button, link } = fill(t, data);

      // En cas de doublon, on récupère la ligne existante au lieu d'en créer une.
      const { rows } = await this.db.query<{
        id: string;
        status: Status;
        dueAt: Date;
        planned: boolean;
        waiting: number;
      }>(
        `INSERT INTO notifications
           (app_id, user_id, event, channel, idempotency_key, recipient, title, body, data,
            anytime, send_at, due_at, format, button, link, sender, expires_at, sent_at, status, error)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz,
           $14, $15, $16, $19, e.at,
           CASE WHEN $18 THEN now() END,
           CASE WHEN $17 THEN 'refused' WHEN $12 > e.at THEN 'canceled' WHEN $18 THEN 'sent'
             ELSE 'queued' END,
           CASE WHEN $17 THEN '${REFUSED}'
             WHEN $12 > e.at THEN 'Périmé avant la prochaine ouverture des envois' END
         FROM (SELECT GREATEST(now(), $11) + make_interval(secs => $13) AS at) AS e
         ON CONFLICT (app_id, idempotency_key, channel)
           DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
         RETURNING id, status, due_at AS "dueAt", due_at > now() AS planned, (
           SELECT count(*)::int FROM (
             SELECT FROM notifications q
             WHERE q.app_id = $1 AND q.channel = $4 AND q.status = 'queued'
               AND (q.due_at IS NULL OR q.due_at <= $12) LIMIT ${COUNTED}
           ) AS w
         ) AS waiting`,
        [
          appId,
          dto.userId,
          dto.event,
          t.channel,
          dto.idempotencyKey,
          t.channel === 'email' ? dto.email : null,
          title,
          body,
          JSON.stringify(data),
          t.anytime,
          sendAt,
          t.dueAt,
          dto.ttl ?? null,
          format,
          button,
          link,
          t.refused,
          // Rien à envoyer : le message est dans la cloche dès maintenant, sauf s'il doit attendre.
          t.channel === 'inbox' && !t.refused && !paused && t.dueAt.getTime() <= Date.now(),
          t.channel === 'email' ? sender : null,
        ],
      );
      const { id, status, dueAt, planned, waiting } = rows[0];
      if (status === 'queued' && !paused) {
        await this.enqueue(t.channel, [{ id, rank: waiting, dueAt }]);
      }
      result.push({
        channel: t.channel,
        id,
        status,
        ...(status === 'queued' && planned && { dueAt }),
      });
    }
    if (blanks.size) {
      await this.alerts.found({
        app: appId,
        key: 'blanks',
        level: 'warn',
        title: 'Des messages partent avec des blancs',
        detail: `Pour « ${dto.event} », il manque dans data : ${[...blanks].join(', ')}. Complétez l'appel dans l'app, ou corrigez le message.`,
      });
    }
    if (limit && !paused) {
      // Les messages sont acceptés : un souci ici ne doit pas faire croire le contraire.
      await this.checkLimit(appId, limit).catch((e) => this.log.error(e));
    }
    return result;
  }

  /** Les messages écrits pour l'app, et les variables qu'ils attendent. */
  async events(appId: string) {
    const { rows } = await this.db.query<{ event: string; channels: Channel[]; text: string }>(
      `SELECT t.event, array_agg(t.channel ORDER BY t.channel) AS channels,
         concat_ws(' ', string_agg(concat_ws(' ', t.title, t.body, t.button), ' ' ORDER BY t.channel),
           m.link) AS text
       FROM templates t LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       WHERE t.app_id = $1 GROUP BY t.event, m.link ORDER BY t.event`,
      [appId],
    );
    return rows.map(({ event, channels, text }) => ({ event, channels, variables: variables(text) }));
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

  /** Renonce à un message qui n'est pas encore parti. Renvoie le nombre de canaux concernés. */
  async cancel(appId: string, idempotencyKey: string): Promise<number> {
    const { rows } = await this.db.query<{ id: string; channel: Channel }>(
      `UPDATE notifications SET status = 'canceled', error = 'Annulé par l''app'
       WHERE app_id = $1 AND idempotency_key = $2 AND status = 'queued' RETURNING id, channel`,
      [appId, idempotencyKey],
    );
    for (const { id, channel } of rows) await this.dropJobs(channel, [id]);
    return rows.length;
  }

  private queue(channel: Channel) {
    return { email: this.emailQueue, push: this.pushQueue, inbox: this.inboxQueue }[channel];
  }

  /**
   * Met des notifications en file. BullMQ ignore celles qui y sont déjà (jobId = id).
   * Si Redis ne répond pas en 2 s, on n'attend pas plus : elles sont enregistrées
   * dans Postgres et MaintenanceService les remettra en file.
   */
  async enqueue(channel: Channel, messages: Waiting[]) {
    const added = this.queue(channel)
      .addBulk(
        messages.map(({ id, rank, dueAt }) => ({
          name: channel,
          data: { id },
          opts: {
            jobId: id,
            priority: priority(rank),
            delay: Math.max(0, (dueAt?.getTime() ?? 0) - Date.now()),
          },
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
      const { rows } = await this.db.query<{
        id: string;
        app: string;
        channel: Channel;
        at: string;
        dueAt: Date | null;
      }>(
        `SELECT n.id, n.app_id AS app, n.channel, n.created_at::text AS at, n.due_at AS "dueAt"
         FROM notifications n JOIN apps a ON a.id = n.app_id
         WHERE n.status = 'queued' AND a.paused_at IS NULL
           AND ($1::text IS NULL AND COALESCE(n.queued_at, n.created_at) < now() - interval '2 minutes'
             OR n.app_id = $1)
           AND ($2::timestamptz IS NULL OR (n.created_at, n.id) > ($2, $3::uuid))
         ORDER BY n.created_at, n.id LIMIT 1000`,
        [appId ?? null, after?.at ?? null, after?.id ?? null],
      );
      for (const channel of CHANNELS) {
        const messages = rows
          .filter((row) => row.channel === channel)
          .map(({ id, app, dueAt }) => {
            const rank = ranks.get(app + channel) ?? 0;
            ranks.set(app + channel, rank + 1);
            return { id, rank, dueAt };
          });
        if (messages.length) await this.enqueue(channel, messages);
      }
      if (rows.length < 1_000) return;
      after = rows.at(-1);
    }
  }

  /** Remet en file des messages que Redis connaît peut-être déjà, à une autre date. */
  async relaunch(messages: { id: string; channel: Channel; dueAt: Date | null }[]) {
    for (const channel of CHANNELS) {
      const ranked = messages
        .filter((message) => message.channel === channel)
        .map(({ id, dueAt }, rank) => ({ id, rank, dueAt }));
      for (let i = 0; i < ranked.length; i += 1_000) {
        const page = ranked.slice(i, i + 1_000);
        await this.dropJobs(channel, page.map(({ id }) => id));
        await this.enqueue(channel, page);
      }
    }
  }

  /** Oublie un essai précédent : BullMQ refuserait sinon un message qu'il connaît déjà. */
  private async dropJobs(channel: Channel, ids: string[]) {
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
      await this.mark(id, 'refused', 0, REFUSED);
      return null;
    }
    const leaves = pending.closed ? pending.next_due : new Date();
    if (pending.expires_at && pending.expires_at < leaves) {
      await this.mark(id, 'canceled', 0, 'Périmé avant de pouvoir partir');
      return null;
    }
    if (!pending.closed) return pending;
    await this.db.query('UPDATE notifications SET due_at = $2 WHERE id = $1', [id, leaves]);
    await job.moveToDelayed(leaves.getTime(), job.token);
    throw new DelayedError(); // ni un échec, ni un essai de perdu
  }

  /**
   * Efface tout ce qui désigne un utilisateur. Les envois restent dans les statistiques,
   * sous un nom qui ne mène plus à personne.
   */
  async forgetUser(appId: string, userId: string) {
    await transaction(this.db, async (tx) => {
      for (const table of ['device_tokens', 'opt_outs']) {
        await tx.query(`DELETE FROM ${table} WHERE app_id = $1 AND user_id = $2`, [appId, userId]);
      }
      await tx.query(
        `UPDATE notifications SET user_id = $3, recipient = NULL, sender = NULL, title = '',
           body = '', button = NULL, link = NULL, data = '{}', idempotency_key = 'effacé:' || id,
           error = CASE WHEN status = 'queued' THEN 'Utilisateur effacé avant l''envoi' ELSE error END,
           status = CASE WHEN status = 'queued' THEN 'canceled' ELSE status END
         WHERE app_id = $1 AND user_id = $2`,
        [appId, userId, `effacé-${randomUUID().slice(0, 8)}`],
      );
    });
  }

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
    await this.db.query(
      `UPDATE notifications SET status = $2, error = $4,
         attempts = GREATEST(attempts, $3), via = $5,
         sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END
       WHERE id = $1 AND (status = 'queued' OR $2 = 'sent' AND status <> 'sent')`,
      [id, status, attempts, error ?? null, via ?? null],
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
