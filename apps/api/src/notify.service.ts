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
import { readFiles, saveFiles } from './files.js';
import { COUNT, type Member, regroup } from './group.js';
import { MetricsService, type Settled as SettledMessage } from './metrics.service.js';
import type { NotifyDto, NotifyManyDto } from './notify.controller.js';
import { refused } from './preferences.service.js';
import { variables } from './render.js';
import { NEXT_DUE, opening, READY_SINCE } from './schedule.js';
import { allows } from './sender.js';

/** inbox : la cloche, dans l'app elle-même. */
export const CHANNELS = ['email', 'push', 'inbox'] as const;
export type Channel = (typeof CHANNELS)[number];
/**
 * grouped : réuni avec d'autres, dans un seul message. skipped : aucun appareil à joindre. refused : la personne n'en veut pas. canceled :
 * abandonné, périmé ou effacé avant de partir.
 */
export type Status = 'queued' | 'sent' | 'grouped' | 'skipped' | 'refused' | 'failed' | 'canceled';

export const PROVIDERS = ['sendgrid', 'microsoft'] as const;
export type Provider = (typeof PROVIDERS)[number];

/** Un appareil Firebase, désigné par son FID ou par un ancien token. */
export type Device = { id: string; isFid: boolean };

export interface NotificationRow {
  id: string;
  app_id: string;
  user_id: string;
  event: string;
  channel: Channel;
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
  /** L'email a des pièces jointes. */
  with_files: boolean;
  groupable: boolean;
  group_count: number | null;
  /** Le titre d'un groupe. null si le message ne se regroupe plus. */
  group_title: string | null;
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
  dueAt: Date;
  /** Il attend ceux qui le suivent, pour partir en un seul message. */
  groupable: boolean;
  senders: string[];
  provider: Provider;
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

/** Ce qu'une demande dit pour toutes les personnes. */
type CommonInput = Pick<NotifyDto, 'event' | 'from' | 'ttl' | 'sendAt' | 'attachments'>;

interface Recipient {
  userId: string;
  email?: string;
  data?: Record<string, unknown>;
  /** Unique : un appel rejoué retrouve le même message. */
  key: string;
}

interface Inserted {
  id: string;
  key: string;
  status: Status;
  dueAt: Date;
  planned: boolean;
  /** Faux si ce message existait déjà. */
  fresh: boolean;
}

const REFUSED = 'La personne ne veut pas recevoir ces messages';
const SLICE = 100;

/** En cas de doublon, on récupère la ligne existante au lieu d'en créer une. */
const INSERT = `
  WITH input AS (
    SELECT i.*, COALESCE(g.due_at, $7::timestamptz) AS due
    FROM json_to_recordset($4::json) AS i (key text, "user" text, recipient text, title text,
      body text, data jsonb, button text, link text, refused boolean)
    -- Un groupe attend déjà : celui-ci part avec lui, à la même heure.
    LEFT JOIN LATERAL (
      SELECT min(q.due_at) AS due_at FROM notifications q
      WHERE $12 AND q.app_id = $1 AND q.user_id = i."user" AND q.event = $2 AND q.channel = $3
        AND q.status = 'queued' AND q.groupable AND q.group_count IS NULL AND q.due_at > now()
        AND q.recipient IS NOT DISTINCT FROM i.recipient AND q.sender IS NOT DISTINCT FROM $11
    ) AS g ON true
  )
  INSERT INTO notifications
    (app_id, event, channel, user_id, idempotency_key, recipient, title, body, data, button, link,
     anytime, send_at, due_at, format, sender, groupable, expires_at, sent_at, status, error)
  SELECT $1, $2, $3, i."user", i.key, i.recipient, i.title, i.body, i.data, i.button, i.link,
    $5, $6::timestamptz, i.due, $9, $11, $12, e.at,
    CASE WHEN $10 AND NOT i.refused THEN now() END,
    CASE WHEN i.refused THEN 'refused' WHEN i.due > e.at THEN 'canceled' WHEN $10 THEN 'sent'
      ELSE 'queued' END,
    CASE WHEN i.refused THEN '${REFUSED}'
      WHEN i.due > e.at THEN 'Périmé avant la prochaine ouverture des envois' END
  FROM input i
  CROSS JOIN (SELECT GREATEST(now(), $6) + make_interval(secs => $8) AS at) AS e
  ON CONFLICT (app_id, idempotency_key, channel)
    DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
  RETURNING id, idempotency_key AS key, status, due_at AS "dueAt", due_at > now() AS planned,
    xmax = 0 AS fresh`;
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
    private readonly metrics: MetricsService,
  ) {}

  /** urgent : un essai depuis le dashboard, qui n'attend pas l'ouverture des envois. */
  async notify(appId: string, dto: NotifyDto, urgent = false): Promise<Accepted[]> {
    const { userId, email, data, idempotencyKey: key, ...message } = dto;
    const [result] = await this.accept(appId, message, [{ userId, email, data, key }], urgent);
    return result;
  }

  /** Le même message à plusieurs personnes. Chacune a sa clé : un appel rejoué ne double rien. */
  async notifyMany(appId: string, { recipients, idempotencyKey, data, ...message }: NotifyManyDto) {
    const users = new Set(recipients.map(({ userId }) => userId));
    if (users.size < recipients.length) {
      throw new BadRequestException('Une personne est deux fois dans recipients');
    }
    const results = await this.accept(
      appId,
      message,
      recipients.map((r) => ({
        userId: r.userId,
        email: r.email,
        data: { ...data, ...r.data },
        key: `${idempotencyKey}:${r.userId}`,
      })),
    );
    return { results: recipients.map(({ userId }, i) => ({ userId, channels: results[i] })) };
  }

  /** Enregistre un message pour chaque personne et par canal, puis les met en file. */
  private async accept(
    appId: string,
    dto: CommonInput,
    recipients: Recipient[],
    urgent = false,
  ): Promise<Accepted[][]> {
    const sendAt = dto.sendAt ? readDate(dto.sendAt) : null;
    // Un message daté, périssable ou avec un fichier a sa propre raison de partir seul.
    const alone = urgent || Boolean(sendAt || dto.ttl);
    const withFiles = Boolean(dto.attachments?.length);
    const { rows: templates } = await this.db.query<Planned>(
      `SELECT t.channel, t.title, t.body, t.format, t.button, m.link, a.paused_at IS NOT NULL AS paused,
         a.hourly_limit AS "limit", a.senders, a.email_provider AS provider,
         EXISTS (SELECT FROM microsoft) AS microsoft, g.groupable,
         o.anytime, CASE WHEN o.anytime THEN o.at ELSE ${opening('o.at')} END AS "dueAt"
       FROM templates t JOIN apps a ON a.id = t.app_id
       LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       CROSS JOIN LATERAL (
         SELECT m.group_minutes IS NOT NULL AND NOT $5 AND t.channel <> 'inbox'
           AND NOT (t.channel = 'email' AND $6) AS groupable
       ) AS g
       CROSS JOIN LATERAL (
         SELECT GREATEST(now(), $3::timestamptz)
             + make_interval(mins => CASE WHEN g.groupable THEN m.group_minutes ELSE 0 END) AS at,
           -- La cloche ne dérange personne : elle n'a pas d'horaires.
           $4 OR COALESCE(m.anytime, false) OR t.channel = 'inbox' AS anytime
       ) AS o
       WHERE t.app_id = $1 AND t.event = $2`,
      [appId, dto.event, sendAt, urgent, alone, withFiles],
    );
    if (!templates.length) {
      throw new UnprocessableEntityException(
        `Aucun message n'est écrit pour l'événement « ${dto.event} »`,
      );
    }
    const sender = dto.from ? readSender(appId, dto.from, templates[0]) : null;
    const { paused, limit, provider } = templates[0];
    const files = readFiles(dto.attachments ?? [], sender !== null || provider === 'microsoft');
    if (paused) await this.refuseFlood(appId);

    const refusals = await this.refusals(appId, dto.event, recipients);
    const blanks = new Set<string>();
    const results: Accepted[][] = recipients.map(() => []);

    for (const t of templates) {
      const reached = recipients.flatMap((recipient, index) => {
        if (t.channel !== 'email' || recipient.email) return [{ ...recipient, index }];
        results[index].push({ channel: t.channel, status: 'skipped' });
        return [];
      });
      if (!reached.length) continue;
      // La cloche n'attend rien, mais son rang ne coûte presque rien à lire.
      const { rows: before } = await this.db.query<{ waiting: number }>(
        `SELECT count(*)::int AS waiting FROM (
           SELECT FROM notifications q
           WHERE q.app_id = $1 AND q.channel = $2 AND q.status = 'queued'
             AND (q.due_at IS NULL OR q.due_at <= $3) LIMIT ${COUNTED}
         ) AS w`,
        [appId, t.channel, t.dueAt],
      );
      let rank = before[0].waiting;

      // Par paquets : mille emails en HTML ne tiendraient pas dans une seule requête.
      for (let i = 0; i < reached.length; i += SLICE) {
        const slice = reached.slice(i, i + SLICE);
        const input = slice.map(({ userId, email, data = {}, key }) => {
          missing(t, data).forEach((name) => blanks.add(name));
          const { title, body, button, link } = fill(t, data);
          const recipient = t.channel === 'email' ? email : null;
          const refused = refusals.has(`${t.channel} ${userId}`);
          return { key, user: userId, recipient, title, body, data, button, link, refused };
        });
        const values = [
          appId,
          dto.event,
          t.channel,
          JSON.stringify(input),
          t.anytime,
          sendAt,
          t.dueAt,
          dto.ttl ?? null,
          t.format,
          // Rien à envoyer : le message est dans la cloche dès maintenant, sauf s'il doit attendre.
          t.channel === 'inbox' && !paused && t.dueAt.getTime() <= Date.now(),
          t.channel === 'email' ? sender : null,
          t.groupable,
        ];
        const attached = t.channel === 'email' ? files : [];
        const rows = attached.length
          ? await transaction(this.db, async (tx) => {
              const { rows } = await tx.query<Inserted>(INSERT, values);
              const fresh = rows.filter((row) => row.fresh).map(({ id }) => id);
              if (fresh.length) await saveFiles(tx, appId, fresh, attached);
              return rows;
            })
          : (await this.db.query<Inserted>(INSERT, values)).rows;

        const byKey = new Map(rows.map((row) => [row.key, row]));
        const queued: Waiting[] = [];
        for (const { key, index } of slice) {
          const { id, status, dueAt, planned } = byKey.get(key)!;
          if (status === 'queued') queued.push({ id, rank: rank++, dueAt });
          results[index].push({
            channel: t.channel,
            id,
            status,
            ...(status === 'queued' && planned && { dueAt }),
          });
        }
        if (queued.length && !paused) await this.enqueue(t.channel, queued);
      }
      this.metrics.accepted(appId, t.channel, reached.length);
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
    return results;
  }

  /** « canal personne » pour chaque refus de ce message. */
  private async refusals(appId: string, event: string, recipients: Recipient[]) {
    const { rows } = await this.db.query<{ refusal: string }>(
      `SELECT o.channel || ' ' || o.user_id AS refusal
       FROM opt_outs o JOIN messages m ON m.app_id = o.app_id AND m.event = o.event
       WHERE o.app_id = $1 AND o.event = $2 AND o.user_id = ANY($3) AND m.label IS NOT NULL`,
      [appId, event, recipients.map(({ userId }) => userId)],
    );
    return new Set(rows.map(({ refusal }) => refusal));
  }

  /** Les messages écrits pour l'app, et les variables qu'ils attendent. */
  async events(appId: string) {
    const { rows } = await this.db.query<{ event: string; channels: Channel[]; text: string; groupTitle: string | null }>(
      `SELECT t.event, array_agg(t.channel ORDER BY t.channel) AS channels,
         concat_ws(' ', string_agg(concat_ws(' ', t.title, t.body, t.button), ' ' ORDER BY t.channel),
           m.link) AS text, m.group_title AS "groupTitle"
       FROM templates t LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       WHERE t.app_id = $1 GROUP BY t.event, m.link, m.group_title ORDER BY t.event`,
      [appId],
    );
    return rows.map(({ event, channels, text, groupTitle }) => {
      // Le service compte lui-même les messages qu'il réunit.
      const own = variables(groupTitle ?? '').filter((name) => name !== COUNT);
      return { event, channels, variables: [...new Set([...variables(text), ...own])] };
    });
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
      await this.mark(id, 'refused', 0, REFUSED);
      return null;
    }
    const leaves = pending.closed ? pending.next_due : new Date();
    if (pending.expires_at && pending.expires_at < leaves) {
      await this.mark(id, 'canceled', 0, 'Périmé avant de pouvoir partir');
      return null;
    }
    if (!pending.closed) return this.gather(pending);
    await this.db.query('UPDATE notifications SET due_at = $2 WHERE id = $1', [id, leaves]);
    await job.moveToDelayed(leaves.getTime(), job.token);
    throw new DelayedError(); // ni un échec, ni un essai de perdu
  }

  /**
   * Réunit les messages qui attendaient avec celui-ci. Le résultat est écrit dans sa ligne : un
   * nouvel essai, ou un renvoi, repart avec le même contenu. null si un autre l'a déjà réuni.
   */
  private async gather(n: NotificationRow): Promise<NotificationRow | null> {
    if (!n.groupable || n.group_count !== null || !n.group_title) return n;
    const same = [n.app_id, n.user_id, n.event, n.channel, n.recipient, n.sender];
    return transaction(this.db, async (tx) => {
      // Deux messages du même groupe peuvent être traités au même instant.
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [JSON.stringify(same)]);
      const { rows } = await tx.query<Member>(
        `SELECT id, title, body, link, data FROM notifications
         WHERE app_id = $1 AND user_id = $2 AND event = $3 AND channel = $4
           AND recipient IS NOT DISTINCT FROM $5 AND sender IS NOT DISTINCT FROM $6
           AND status = 'queued' AND groupable AND group_count IS NULL
           AND (due_at <= now() + interval '1 second' OR id = $7)
         ORDER BY created_at, id FOR UPDATE`,
        [...same, n.id],
      );
      if (!rows.some(({ id }) => id === n.id)) return null;
      const content =
        rows.length > 1
          ? regroup(n.channel, n.group_title!, rows)
          : { title: n.title, body: n.body, format: n.format, button: n.button, link: n.link };
      await tx.query(
        `UPDATE notifications SET title = $2, body = $3, format = $4, button = $5, link = $6,
           group_count = $7 WHERE id = $1`,
        [n.id, content.title, content.body, content.format, content.button, content.link, rows.length],
      );
      const others = rows.filter(({ id }) => id !== n.id).map(({ id }) => id);
      await tx.query(
        "UPDATE notifications SET status = 'grouped', group_id = $2, error = NULL WHERE id = ANY($1)",
        [others, n.id],
      );
      return { ...n, ...content, group_count: rows.length };
    });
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
        `DELETE FROM notification_files WHERE notification_id IN (
           SELECT id FROM notifications WHERE app_id = $1 AND user_id = $2)`,
        [appId, userId],
      );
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
