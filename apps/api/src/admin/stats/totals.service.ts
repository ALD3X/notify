import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../../config.js';
import { STATS_DB } from '../../stats-db.js';
import type { Period } from '../period.js';
import { COUNTS, LEFT, PERIOD, type Point, SECONDS, TRACKING } from './sql.js';

/** Les chiffres clés et les courbes. */
@Injectable()
export class StatsTotals {
  constructor(@Inject(STATS_DB) private readonly db: Pool) {}

  /** Une ligne par app et une pour l'ensemble (app = null), pour chaque période. */
  async totals(p: Period, apps: string[] | null) {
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
  async series(p: Period, apps: string[] | null) {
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
}
