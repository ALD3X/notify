import { setTimeout as sleep } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { Pool } from 'pg';
import { timezone } from '../config.js';
import { alone, LOCKS } from '../db.js';
import { BY_MICROSOFT } from '../microsoft.service.js';
import { READY_SINCE } from '../schedule.js';
import { checkBackup } from '../smtp.js';
import { STATS_DB } from '../stats-db.js';
import { AlertsService, type Problem } from './alerts.service.js';

const MINUTE = 60_000;

const USUAL = 20; // messages en trois heures, pour que leur absence veuille dire quelque chose

const many = { email: "d'emails", push: 'de push' };
const percent = (share: number) => `${(share * 100).toFixed(1).replace('.', ',')} %`;

function duration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 120) return `${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} heures` : `${Math.round(hours / 24)} jours`;
}

/** Ce qui se mesure à chaque passage. Ces alertes se ferment quand la mesure redevient bonne. */
const MEASURED = [
  'failures:email',
  'failures:push',
  'waiting',
  'paused',
  'volume',
  'repeats',
  'redis',
  'bounces',
  'complaints',
  'fallback',
  'backup',
  'mailbox',
  'microsoft-key',
  'sso-key',
];

/** Cherche les problèmes chaque minute, sans attendre qu'une personne regarde le dashboard. */
@Injectable()
export class AlertWatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('alerts');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private backupChecked = 0;
  private readonly busiest = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly db: Pool,
    @Inject(STATS_DB) private readonly statsDb: Pool,
    @InjectQueue('email') private readonly queue: Queue,
    private readonly alerts: AlertsService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      this.running = this.check().catch((e) => this.log.error(e));
    }, MINUTE);
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  async check() {
    await alone(this.db, LOCKS.watch, async () => {
      const results = await Promise.allSettled([
        this.failures(),
        this.waiting(),
        this.paused(),
        this.volume(),
        this.repeats(),
        this.silence(),
        this.rejections(),
        this.fallback(),
        this.backup(),
        this.mailboxes(),
        this.microsoftKey(),
        this.ssoKey(),
        this.redis(),
      ]);
      const problems = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
      for (const problem of problems) await this.alerts.found(problem);
      const broken = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
      if (broken.length) {
        // Les autres recherches ont servi. Mais on ne sait plus ce qui est réglé, et le signe
        // de vie doit manquer : le service ne surveille plus tout.
        broken.forEach((e) => this.log.error(e));
        return;
      }
      await this.close();
      if (!problems.some((p) => p.app === null && p.level === 'critical')) await this.heartbeat();
    });
  }

  /** Les échecs, et ce qui en est à un nouvel essai : une panne se voit avant l'abandon. */
  private async failures(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{
      app: string;
      channel: keyof typeof many;
      /** Les cinq derniers messages ont échoué, à n'importe quel moment depuis un jour. */
      dead: boolean;
      bad: number;
      total: number;
      cause: string;
    }>(
      `SELECT a.id AS app, c.channel, last.dead, recent.bad, recent.total,
         COALESCE(recent.cause, last.cause) AS cause
       FROM apps a CROSS JOIN (VALUES ('email'), ('push')) AS c (channel)
       CROSS JOIN LATERAL (
         SELECT count(*) = 5 AND bool_and(status = 'failed') AS dead, max(error) AS cause
         FROM (
           SELECT status, error FROM notifications n
           WHERE n.app_id = a.id AND n.channel = c.channel AND n.status IN ('sent', 'failed')
             AND n.created_at > now() - interval '1 day'
           ORDER BY n.created_at DESC LIMIT 5
         ) AS five
       ) AS last
       CROSS JOIN LATERAL (
         SELECT count(*)::int AS total,
           count(*) FILTER (WHERE status <> 'sent')::int AS bad,
           mode() WITHIN GROUP (ORDER BY error) FILTER (WHERE status <> 'sent') AS cause
         FROM notifications n
         WHERE n.app_id = a.id AND n.channel = c.channel
           AND n.created_at > now() - interval '15 minutes'
           AND (n.status IN ('sent', 'failed') OR n.status = 'queued' AND n.error IS NOT NULL)
       ) AS recent
       WHERE (last.dead OR recent.bad >= 5 AND recent.bad >= 0.1 * recent.total)
         -- Un réglage refusé a déjà sa propre alerte, qui dit quoi corriger.
         AND NOT EXISTS (
           SELECT FROM alerts r WHERE r.resolved_at IS NULL AND (r.app_id = a.id OR r.app_id IS NULL)
             AND (r.key = 'refused:' || c.channel OR r.key = 'refused:microsoft'
               AND c.channel = 'email' AND a.email_provider = 'microsoft'))`,
    );
    return rows.map(({ app, channel, dead, bad, total, cause }) => ({
      app,
      key: `failures:${channel}`,
      level: dead ? 'critical' : 'error',
      title: dead ? `Plus aucun ${channel} ne part` : `Trop ${many[channel]} échouent`,
      detail: dead
        ? `Les 5 derniers ont échoué. Cause : ${cause}`
        : `${bad} échecs sur ${total} envois en 15 minutes. Cause la plus fréquente : ${cause}`,
    }));
  }

  /** Des messages jamais essayés : la file est arrêtée, ou elle ne suit plus. */
  private async waiting(): Promise<Problem[]> {
    // Après une suspension, l'attente se compte depuis la reprise.
    const since = `GREATEST(${READY_SINCE}, a.resumed_at)`;
    const { rows } = await this.statsDb.query<{
      count: number;
      age: number;
      /** Sans les boîtes Microsoft, qui ont leur propre rythme. */
      others: number;
      othersAge: number | null;
      moving: boolean;
    }>(
      `SELECT count(*)::int AS count, extract(epoch FROM now() - min(${since}))::float8 AS age,
         count(*) FILTER (WHERE NOT ${BY_MICROSOFT})::int AS others,
         extract(epoch FROM now() - min(${since}) FILTER (WHERE NOT ${BY_MICROSOFT}))::float8
           AS "othersAge",
         EXISTS (SELECT FROM notifications s WHERE s.sent_at > now() - interval '5 minutes'
           AND s.created_at > now() - interval '1 day' AND s.channel <> 'inbox') AS moving
       FROM notifications n JOIN apps a ON a.id = n.app_id
       WHERE n.status = 'queued' AND n.error IS NULL AND a.paused_at IS NULL
         AND (n.due_at IS NULL OR n.due_at <= now())`,
    );
    const [{ count, age, others, othersAge, moving }] = rows;
    const detail = (n: number, seconds: number) =>
      `${n} messages attendent, le plus ancien depuis ${duration(seconds)}.`;
    if (count && age >= 5 * 60 && !moving) {
      return [
        {
          app: null,
          key: 'waiting',
          level: 'critical',
          title: 'Les messages ne partent plus',
          detail: `${detail(count, age)} Rien n'est parti depuis 5 minutes. Vérifiez Redis et les logs de l'API.`,
        },
      ];
    }
    if (!othersAge || othersAge < 15 * 60) return [];
    return [
      {
        app: null,
        key: 'waiting',
        level: 'warn',
        title: 'Les messages prennent du retard',
        detail: `${detail(others, othersAge)} Les envois continuent, mais les apps en demandent plus que le service n'en traite.`,
      },
    ];
  }

  /** Microsoft limite le rythme de chaque boîte : un envoi en masse s'y accumule. */
  private async mailboxes(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{ app: string; count: number; age: number }>(
      `SELECT a.id AS app, count(*)::int AS count,
         extract(epoch FROM now() - min(GREATEST(${READY_SINCE}, a.resumed_at)))::float8 AS age
       FROM notifications n JOIN apps a ON a.id = n.app_id
       WHERE n.status = 'queued' AND n.error IS NULL AND a.paused_at IS NULL
         AND (n.due_at IS NULL OR n.due_at <= now()) AND ${BY_MICROSOFT}
       GROUP BY a.id
       HAVING min(GREATEST(${READY_SINCE}, a.resumed_at)) < now() - interval '15 minutes'
         -- Sinon, tout est arrêté : une autre alerte le dit.
         AND EXISTS (SELECT FROM notifications s WHERE s.app_id = a.id AND s.via = 'microsoft'
           AND s.sent_at > now() - interval '5 minutes')`,
    );
    return rows.map(({ app, count, age }) => ({
      app,
      key: 'mailbox',
      level: 'warn',
      title: "Une boîte Microsoft 365 a trop d'emails à envoyer",
      detail: `${count} emails attendent, le plus ancien depuis ${duration(age)}. Microsoft en accepte 30 par minute et par boîte : un envoi en masse passe mieux par SendGrid.`,
    }));
  }

  /** Le secret déposé a une date de fin, choisie chez Microsoft. Ensuite, plus rien ne part. */
  private async microsoftKey(): Promise<Problem[]> {
    const end = await this.endingSoon('microsoft');
    if (!end) return [];
    const { days, date } = end;
    return [
      {
        app: null,
        key: 'microsoft-key',
        level: days > 7 ? 'warn' : 'error',
        title:
          days > 0
            ? 'Le secret de Microsoft 365 va bientôt expirer'
            : 'Le secret de Microsoft 365 a expiré',
        detail: `Date de fin : le ${date}. Créez un nouveau secret client chez Microsoft, puis déposez-le dans le dashboard, page Microsoft 365. Sans lui, les emails qui passent par Microsoft ne partiront plus.`,
      },
    ];
  }

  /** Même chose pour la connexion au dashboard : ensuite, plus personne n'entre avec ce compte. */
  private async ssoKey(): Promise<Problem[]> {
    const end = await this.endingSoon("sso WHERE state = 'live'");
    if (!end) return [];
    const { days, date } = end;
    return [
      {
        app: null,
        key: 'sso-key',
        level: days > 7 ? 'warn' : 'error',
        title:
          days > 0
            ? "Le secret de la connexion d'entreprise va bientôt expirer"
            : "Le secret de la connexion d'entreprise a expiré",
        detail: `Date de fin : le ${date}. Créez un nouveau secret client chez le fournisseur, puis déposez-le dans le dashboard, « Administration », « Connexion ». Sans lui, plus personne n'entrera avec le compte de l'entreprise.`,
      },
    ];
  }

  /** Les jours qui restent à un secret, s'il y en a 30 au plus. */
  private async endingSoon(from: string) {
    const { rows } = await this.statsDb.query<{ days: number | null; date: string }>(
      `SELECT expires_on - (now() AT TIME ZONE $1)::date AS days,
         to_char(expires_on, 'DD/MM/YYYY') AS date
       FROM ${from}`,
      [timezone()],
    );
    const [end] = rows;
    if (!end || end.days === null || end.days > 30) return null;
    return { days: end.days, date: end.date };
  }

  /** Une suspension oubliée : des messages s'accumulent sans que personne ne le voie. */
  private async paused(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{ app: string; count: number; age: number }>(
      `SELECT a.id AS app, count(*)::int AS count,
         extract(epoch FROM now() - a.paused_at)::float8 AS age
       FROM apps a JOIN notifications n ON n.app_id = a.id AND n.status = 'queued'
       WHERE a.paused_at < now() - interval '1 hour'
       GROUP BY a.id`,
    );
    return rows.map(({ app, count, age }) => ({
      app,
      key: 'paused',
      level: 'warn',
      title: 'Envois toujours suspendus',
      detail: `${count} ${count < 2 ? 'message attend' : 'messages attendent'}. La suspension dure depuis ${duration(age)}.`,
    }));
  }

  /** Beaucoup plus de messages que d'habitude : une boucle dans l'app, peut-être. */
  private async volume(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{ app: string; count: number }>(
      `SELECT app_id AS app, count(*)::int AS count FROM notifications
       WHERE created_at > now() - interval '1 hour' GROUP BY 1 HAVING count(*) >= 500`,
    );
    const found: Problem[] = [];
    for (const { app, count } of rows) {
      const usual = await this.busiestHour(app);
      if (!usual || count < 3 * usual) continue;
      found.push({
        app,
        key: 'volume',
        level: 'warn',
        title: "Beaucoup plus de messages que d'habitude",
        detail: `${count} en une heure, contre ${usual} au plus ces 30 derniers jours. Si ce n'est pas voulu, suspendez les envois de cette app.`,
      });
    }
    return found;
  }

  /** L'heure la plus chargée des 30 derniers jours. 0 pour une app trop récente. */
  private async busiestHour(app: string): Promise<number> {
    const known = this.busiest.get(app);
    if (known && known.until > Date.now()) return known.count;
    const { rows } = await this.statsDb.query<{ count: number }>(
      `SELECT COALESCE(max(count), 0)::int AS count FROM (
         SELECT count(*) FROM notifications
         WHERE app_id = $1 AND created_at > now() - interval '30 days'
           AND created_at < now() - interval '2 hours'
         GROUP BY date_trunc('hour', created_at)
       ) AS hours`,
      [app],
    );
    const [{ count }] = rows;
    this.busiest.set(app, { count, until: Date.now() + 6 * 60 * MINUTE });
    return count;
  }

  /**
   * Le même message, encore et encore, à la même personne. Sans la nommer : une alerte peut
   * sortir du dashboard, et n'est pas effacée avec cette personne.
   */
  private async repeats(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{ app: string; event: string; count: number }>(
      `SELECT DISTINCT ON (app_id) app_id AS app, event, count(*)::int AS count FROM notifications
       WHERE created_at > now() - interval '1 hour'
       GROUP BY app_id, event, channel, user_id HAVING count(*) >= 30
       ORDER BY app_id, count(*) DESC`,
    );
    return rows.map(({ app, event, count }) => ({
      app,
      key: 'repeats',
      level: 'warn',
      title: 'Une même personne reçoit trop de messages',
      detail: `« ${event} » a été demandé ${count} fois pour elle en une heure. L'app boucle peut-être, ou change d'idempotencyKey à chaque essai.`,
    }));
  }

  /**
   * Une app qui se tait, à une heure où elle demande toujours des envois. Elle ne peut pas le
   * signaler elle-même : elle est arrêtée, ne joint plus le service, ou sa clé est révoquée.
   */
  private async silence(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{ app: string; age: number }>(
      `SELECT a.id AS app, extract(epoch FROM now() - last.at)::float8 AS age
       FROM apps a
       CROSS JOIN LATERAL (
         SELECT max(n.created_at) AS at FROM notifications n WHERE n.app_id = a.id
       ) AS last
       WHERE last.at < now() - interval '3 hours' AND ${USUAL} <= ALL (
         -- Le même créneau, les trois semaines précédentes
         SELECT (
           SELECT count(*) FROM (
             SELECT FROM notifications n
             WHERE n.app_id = a.id AND n.created_at <= now() - make_interval(weeks => week)
               AND n.created_at > now() - make_interval(weeks => week, hours => 3)
             LIMIT ${USUAL}
           ) AS heard
         ) FROM generate_series(1, 3) AS week)`,
    );
    return rows.map(({ app, age }) => ({
      app,
      key: 'silence',
      level: 'warn',
      title: "Cette app ne demande plus d'envois",
      detail: `Rien depuis ${duration(age)}, alors qu'elle en demande chaque semaine à cette heure-ci. Vérifiez qu'elle tourne, qu'elle joint le service et que sa clé d'accès est valable.`,
    }));
  }

  /** Les emails partis mais refusés par leur destinataire, d'après le suivi de SendGrid. */
  private async rejections(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{
      app: string;
      settled: number;
      rejected: number;
      complained: number;
    }>(
      `SELECT app_id AS app, count(rejected_at)::int AS rejected,
         count(complained_at)::int AS complained,
         count(*) FILTER (WHERE delivered_at IS NOT NULL OR rejected_at IS NOT NULL)::int AS settled
       FROM notifications
       WHERE channel = 'email' AND created_at > now() - interval '1 day'
       GROUP BY 1`,
    );
    return rows.flatMap(({ app, settled, rejected, complained }) => {
      const found: Problem[] = [];
      if (rejected >= 10 && rejected >= 0.05 * settled) {
        found.push({
          app,
          key: 'bounces',
          level: rejected >= 0.1 * settled ? 'error' : 'warn',
          title: "Beaucoup d'emails sont rejetés",
          detail: `${rejected} sur ${settled} en 24 heures (${percent(rejected / settled)}). À ce niveau, les messageries se méfient de l'expéditeur. Retirez les adresses qui n'existent plus.`,
        });
      }
      if (complained >= 3 && complained >= 0.003 * settled) {
        found.push({
          app,
          key: 'complaints',
          level: 'warn',
          title: 'Des destinataires signalent ces emails comme spam',
          detail: `${complained} sur ${settled} en 24 heures (${percent(complained / settled)}). Vérifiez que chaque destinataire attend bien ces messages.`,
        });
      }
      return found;
    });
  }

  /** SendGrid ne marche pas : les emails partent par le serveur de secours. */
  private async fallback(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{ count: number; cause: string }>(
      `SELECT count(*)::int AS count, mode() WITHIN GROUP (ORDER BY error) AS cause
       FROM notifications
       WHERE via = 'smtp' AND error IS NOT NULL AND sent_at > now() - interval '5 minutes'`,
    );
    const [{ count, cause }] = rows;
    if (!count) return [];
    const key = cause.includes('SendGrid 401')
      ? "Vérifiez SENDGRID_API_KEY, et le crédit d'envois du compte SendGrid."
      : 'Le service réessaie SendGrid chaque minute.';
    return [
      {
        app: null,
        key: 'fallback',
        level: 'error',
        title: 'Les emails partent par le serveur de secours',
        detail: `${count} en 5 minutes. Cause : ${cause}. ${key} Ces emails n'ont pas de suivi : ni livrés, ni ouverts.`,
      },
    ];
  }

  /** Un secours en panne ne se remarquerait que le jour où il doit servir. */
  private async backup(): Promise<Problem[]> {
    if (Date.now() < this.backupChecked + 60 * MINUTE) return [];
    const problem = await checkBackup();
    if (!problem) {
      this.backupChecked = Date.now();
      return [];
    }
    return [
      {
        app: null,
        key: 'backup',
        level: 'warn',
        title: "Le serveur d'email de secours ne répond pas",
        detail: `Si SendGrid tombe, les emails attendront son retour. Vérifiez SMTP_URL. Détail : ${problem}.`,
      },
    ];
  }

  private async redis(): Promise<Problem[]> {
    // Sans Redis, une commande attend son retour au lieu d'échouer, d'où la limite de temps.
    const answer = this.queue.isPaused().then(() => null, (e: Error) => e.message);
    const problem = await Promise.race([
      answer,
      sleep(3_000, 'pas de réponse en 3 secondes', { ref: false }),
    ]);
    if (!problem) return [];
    return [
      {
        app: null,
        key: 'redis',
        level: 'critical',
        title: 'Redis ne répond pas',
        detail: `Les messages demandés par les apps sont gardés et partiront à son retour. Détail : ${problem}.`,
      },
    ];
  }

  private async close() {
    // Dix minutes sans revoir le problème : une panne qui clignote ne fait qu'une alerte.
    await this.db.query(
      `UPDATE alerts SET resolved_at = now()
       WHERE resolved_at IS NULL AND NOT reported AND key = ANY($1)
         AND last_at < now() - interval '10 minutes'`,
      [MEASURED],
    );
    // Un message est parti depuis : le réglage refusé a été corrigé.
    await this.db.query(
      `UPDATE alerts a SET resolved_at = now()
       WHERE resolved_at IS NULL AND NOT reported
         AND key IN ('refused:email', 'refused:push', 'refused:microsoft')
         AND EXISTS (
           SELECT FROM notifications n
           WHERE n.sent_at > a.last_at AND n.created_at > a.last_at - interval '1 hour'
             AND CASE
               WHEN a.key = 'refused:microsoft' THEN n.via = 'microsoft'
               -- La clé de SendGrid ou de Firebase, commune à toutes les apps
               WHEN a.app_id IS NULL THEN n.channel = split_part(a.key, ':', 2) AND n.via IS NULL
               -- Par le chemin habituel de l'app : ni le secours, ni la boîte d'une personne
               ELSE n.app_id = a.app_id AND n.channel = split_part(a.key, ':', 2)
                 AND n.via IS DISTINCT FROM 'smtp' AND n.sender IS NULL
             END)`,
    );
    // L'app demande de nouveau des envois.
    await this.db.query(
      `UPDATE alerts a SET resolved_at = now()
       WHERE resolved_at IS NULL AND NOT reported AND key = 'silence'
         AND EXISTS (
           SELECT FROM notifications n WHERE n.app_id = a.app_id AND n.created_at > a.last_at)`,
    );
    // Sans nouvelles depuis longtemps : fermée sans déranger personne.
    await this.db.query(
      `WITH forgotten AS (
         UPDATE alerts SET resolved_at = now(), forgotten = true
         WHERE resolved_at IS NULL
           AND (reported OR key IN ('refused:apns', 'refused:call', 'refused:sender',
             'refused:mailbox', 'unknown-event', 'blanks', 'silence', 'sso',
             'sso-groups', 'rekey'))
           AND last_at < now() - CASE WHEN level >= 'error' THEN interval '7 days'
             ELSE interval '1 day' END
         RETURNING id
       )
       DELETE FROM alert_notices WHERE alert_id IN (SELECT id FROM forgotten)`,
    );
  }

  /**
   * Le service ne peut pas signaler son propre arrêt. Une surveillance extérieure s'en
   * charge : elle s'inquiète quand cet appel ne vient plus.
   */
  private async heartbeat() {
    const url = process.env.HEARTBEAT_URL;
    if (!url) return;
    await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch((e) =>
      this.log.warn(`HEARTBEAT_URL est injoignable : ${e.message}`),
    );
  }
}
