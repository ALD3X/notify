import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../config.js';
import { FcmService } from '../fcm.service.js';
import { PLANNED, READY_SINCE } from '../schedule.js';
import { SharedResults } from '../shared-results.js';
import { STATS_DB } from '../stats-db.js';
import { TrackingService } from '../tracking.service.js';
import { LogService } from './log.service.js';
import { type Period, type PeriodQuery, resolvePeriod } from './period.js';

type Point = { at: string; email: number; push: number; failed: number };

/** Un message prévu, ou renvoyé après un échec, n'attend que depuis cette date. */
const SECONDS = `extract(epoch FROM n.sent_at - ${READY_SINCE})::float8`;
/** Bornes en secondes : moins de 1 s, 5 s, 30 s, 5 min, et au-delà. */
const DELAY_STEPS = 'ARRAY[1, 5, 30, 300]::float8[]';

/** Parti vers la personne. La cloche n'envoie rien : elle se compte à part. */
const LEFT = "n.status = 'sent' AND n.channel <> 'inbox'";

const COUNTS = `
  count(*) FILTER (WHERE n.status = 'sent' AND n.channel = 'email')::int AS email,
  count(*) FILTER (WHERE n.status = 'sent' AND n.channel = 'push')::int AS push,
  count(*) FILTER (WHERE n.status = 'failed')::int AS failed`;

const TRACKING = `
  -- Seul SendGrid raconte la suite. Ces emails-là n'auront jamais de nouvelles.
  count(*) FILTER (WHERE n.status = 'sent' AND n.via = 'microsoft')::int AS microsoft,
  count(*) FILTER (WHERE n.status = 'sent' AND n.via = 'smtp')::int AS backup,
  count(*) FILTER (WHERE n.delivered_at IS NOT NULL AND n.rejected_at IS NULL)::int AS delivered,
  count(n.opened_at)::int AS opened,
  count(n.clicked_at)::int AS clicked,
  count(n.rejected_at)::int AS rejected,
  count(n.complained_at)::int AS complained`;

// $1 et $2 = période, $3 = apps (null = toutes)
const PERIOD = `n.created_at >= $1 AND n.created_at < $2
  AND ($3::text[] IS NULL OR n.app_id = ANY($3))`;

@Injectable()
export class StatsService {
  private readonly measured = new SharedResults<Awaited<ReturnType<StatsService['measure']>>>();

  constructor(
    @Inject(STATS_DB) private readonly db: Pool,
    private readonly fcm: FcmService,
    private readonly tracking: TrackingService,
    private readonly log: LogService,
  ) {}

  /** Tout ce qu'affiche une page de KPI, pour ces apps, ou pour toutes si apps est null. */
  async get(query: PeriodQuery, apps: string[] | null) {
    const key = JSON.stringify([query.period, query.from, query.to, apps]);
    const [{ totals, series, ...measured }, queue, devices, recent] = await Promise.all([
      this.measured.get(key, () => this.measure(query, apps)),
      this.queue(apps),
      this.devices(apps),
      this.log.list({ ...query, limit: 10 }, apps),
    ]);

    const of = (id: string | null, current: boolean) =>
      totals.find((t) => t.app === id && t.current === current) ?? null;
    const perApp = Map.groupBy(series, (point) => point.app);
    const projects = await this.fcm.projects([...perApp.keys()]);
    return {
      ...measured,
      timezone: timezone(),
      tracking: this.tracking.enabled || (of(null, true)?.delivered ?? 0) > 0,
      totals: of(null, true),
      previous: of(null, false),
      apps: [...perApp].map(([id, points]) => ({
        id,
        firebaseProject: projects.get(id) ?? null,
        totals: of(id, true),
        previous: of(id, false),
        series: points.map(({ app: _, ...point }) => point),
      })),
      queue,
      devices,
      recent: recent.rows,
    };
  }

  /** Ce qui relit tous les envois de la période : plusieurs secondes s'il y en a un million. */
  private async measure(query: PeriodQuery, apps: string[] | null) {
    const at = new Date();
    const period = await resolvePeriod(this.db, query);
    const [totals, series, events, hours, delays, causes, users] = await Promise.all([
      this.totals(period, apps),
      this.series(period, apps),
      this.events(period, apps),
      this.hours(period, apps),
      this.delays(period, apps),
      this.causes(period, apps),
      this.topUsers(period, apps),
    ]);
    return { at, period, totals, series, events, hours, delays, causes, users };
  }

  /** Une ligne par app et une pour l'ensemble (app = null), pour chaque période. */
  private async totals(p: Period, apps: string[] | null) {
    const both = `(n.created_at >= $1 AND n.created_at < $2
        OR n.created_at >= $4 AND n.created_at < $5)
      AND ($3::text[] IS NULL OR n.app_id = ANY($3))`;
    const params = [p.from, p.to, apps, p.previousFrom, p.previousTo];
    const [totals, users] = await Promise.all([
      this.db.query<{ app: string | null; current: boolean; delivered: number }>(
        `SELECT n.app_id AS app, n.created_at >= $1 AS current, ${COUNTS},
           count(*) FILTER (WHERE n.status = 'skipped')::int AS skipped,
           count(*) FILTER (WHERE n.status = 'sent' AND n.attempts > 1)::int AS retried,
           count(*) FILTER (WHERE n.status = 'sent' AND n.channel = 'inbox')::int AS inbox,
           count(n.read_at)::int AS read,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY ${SECONDS}) FILTER (WHERE ${LEFT}) AS median,
           percentile_cont(0.95) WITHIN GROUP (ORDER BY ${SECONDS}) FILTER (WHERE ${LEFT}) AS p95,
           ${TRACKING}
         FROM notifications n WHERE ${both}
         GROUP BY GROUPING SETS ((2), (1, 2))`,
        params,
      ),
      // À part : compter les utilisateurs dans la requête précédente la rend trois fois
      // plus lente.
      this.db.query<{ app: string; current: boolean; users: number }>(
        `SELECT app, current, count(*)::int AS users
         FROM (
           SELECT DISTINCT n.app_id AS app, n.user_id, n.created_at >= $1 AS current
           FROM notifications n WHERE ${LEFT} AND ${both}
         ) AS t
         GROUP BY 1, 2`,
        params,
      ),
    ]);
    return totals.rows.map((t) => ({
      ...t,
      users: users.rows
        .filter((u) => u.current === t.current && (t.app === null || u.app === t.app))
        .reduce((sum, u) => sum + u.users, 0),
    }));
  }

  /** Les points du graphique, y compris ceux sans envoi. Heures locales. */
  private async series(p: Period, apps: string[] | null) {
    const { rows } = await this.db.query<Point & { app: string }>(
      `WITH counts AS (
         SELECT n.app_id, date_trunc($4, n.created_at AT TIME ZONE $5) AS at, ${COUNTS}
         FROM notifications n WHERE ${PERIOD} GROUP BY 1, 2
       )
       SELECT a.id AS app, to_char(b.at, 'YYYY-MM-DD"T"HH24:MI') AS at,
         COALESCE(c.email, 0) AS email,
         COALESCE(c.push, 0) AS push,
         COALESCE(c.failed, 0) AS failed
       FROM apps a
       CROSS JOIN generate_series(
         date_trunc($4, $1::timestamptz AT TIME ZONE $5),
         ($2::timestamptz - interval '1 second') AT TIME ZONE $5,
         ('1 ' || $4)::interval
       ) AS b(at)
       LEFT JOIN counts c ON c.app_id = a.id AND c.at = b.at
       WHERE $3::text[] IS NULL OR a.id = ANY($3)
       ORDER BY a.id, b.at`,
      [p.from, p.to, apps, p.bucket, timezone()],
    );
    return rows;
  }

  private async events(p: Period, apps: string[] | null) {
    const { rows } = await this.db.query(
      `WITH current AS (
         SELECT n.app_id AS app, n.event, n.channel,
           count(*) FILTER (WHERE n.status = 'sent')::int AS sent,
           count(*) FILTER (WHERE n.status = 'failed')::int AS failed,
           count(*) FILTER (WHERE n.status = 'skipped')::int AS skipped,
           count(*) FILTER (WHERE n.status = 'refused')::int AS refused,
           count(*) FILTER (WHERE n.status = 'queued')::int AS queued,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY ${SECONDS}) FILTER (WHERE ${LEFT}) AS median,
           count(n.read_at)::int AS read,
           ${TRACKING},
           max(n.created_at) AS last
         FROM notifications n WHERE ${PERIOD} GROUP BY 1, 2, 3
       ), previous AS (
         SELECT n.app_id AS app, n.event, n.channel, count(*)::int AS sent
         FROM notifications n
         WHERE n.status = 'sent' AND n.created_at >= $4 AND n.created_at < $5
           AND ($3::text[] IS NULL OR n.app_id = ANY($3))
         GROUP BY 1, 2, 3
       )
       SELECT c.*, COALESCE(p.sent, 0) AS "previousSent"
       FROM current c LEFT JOIN previous p USING (app, event, channel)
       ORDER BY c.sent DESC, c.event, c.channel`,
      [p.from, p.to, apps, p.previousFrom, p.previousTo],
    );
    return rows;
  }

  /** Envois par jour de la semaine (1 = lundi) et par heure, dès une semaine de données. */
  private async hours(p: Period, apps: string[] | null) {
    if (p.to.getTime() - p.from.getTime() < 6.9 * 86_400_000) return [];
    const { rows } = await this.db.query(
      `SELECT extract(isodow FROM local)::int AS weekday, extract(hour FROM local)::int AS hour,
         count(*)::int AS count
       FROM (
         SELECT n.created_at AT TIME ZONE $4 AS local
         FROM notifications n WHERE ${LEFT} AND ${PERIOD}
       ) AS t
       GROUP BY 1, 2`,
      [p.from, p.to, apps, timezone()],
    );
    return rows;
  }

  /** Nombre d'envois par tranche de délai, dans l'ordre de DELAY_STEPS. */
  private async delays(p: Period, apps: string[] | null): Promise<number[]> {
    const { rows } = await this.db.query<{ step: number; count: number }>(
      `SELECT width_bucket(${SECONDS}, ${DELAY_STEPS}) AS step, count(*)::int AS count
       FROM notifications n WHERE ${LEFT} AND ${PERIOD} GROUP BY 1`,
      [p.from, p.to, apps],
    );
    return [0, 1, 2, 3, 4].map((s) => rows.find((r) => r.step === s)?.count ?? 0);
  }

  /** Une ligne par cause : une clé révoquée ne noie pas les autres problèmes. */
  private async causes(p: Period, apps: string[] | null) {
    const { rows } = await this.db.query(
      `SELECT n.app_id AS app, n.event, n.channel, c.kind, c.cause,
         count(*)::int AS count,
         count(DISTINCT n.user_id)::int AS users,
         max(n.created_at) AS last
       FROM notifications n
       CROSS JOIN LATERAL (
         SELECT 'failed' AS kind, n.error AS cause WHERE n.status = 'failed'
         UNION ALL
         SELECT 'rejected', n.reject_reason WHERE n.rejected_at IS NOT NULL
       ) AS c
       WHERE ${PERIOD}
       GROUP BY 1, 2, 3, 4, 5 ORDER BY count DESC, last DESC LIMIT 12`,
      [p.from, p.to, apps],
    );
    return rows;
  }

  private async topUsers(p: Period, apps: string[] | null) {
    const { rows } = await this.db.query(
      `SELECT n.app_id AS app, n.user_id AS "userId", ${COUNTS}, max(n.created_at) AS last
       FROM notifications n WHERE ${LEFT} AND ${PERIOD}
       GROUP BY 1, 2 ORDER BY count(*) DESC, last DESC LIMIT 8`,
      [p.from, p.to, apps],
    );
    return rows;
  }

  /** L'attente en ce moment, quelle que soit la période affichée. */
  private async queue(apps: string[] | null) {
    const { rows } = await this.db.query(
      `SELECT count(*) FILTER (WHERE NOT planned)::int AS waiting,
         count(error) FILTER (WHERE NOT planned)::int AS retrying,
         min(since) FILTER (WHERE NOT planned) AS oldest,
         count(*) FILTER (WHERE planned)::int AS planned,
         min(due_at) FILTER (WHERE planned) AS next
       FROM (
         SELECT n.error, n.due_at, ${READY_SINCE} AS since, COALESCE(${PLANNED}, false) AS planned
         FROM notifications n
         WHERE n.status = 'queued' AND ($1::text[] IS NULL OR n.app_id = ANY($1))
       ) AS q`,
      [apps],
    );
    return rows[0];
  }

  private async devices(apps: string[] | null) {
    const { rows } = await this.db.query(
      `SELECT count(*)::int AS total, count(DISTINCT (app_id, user_id))::int AS users
       FROM device_tokens WHERE $1::text[] IS NULL OR app_id = ANY($1)`,
      [apps],
    );
    return rows[0];
  }
}
