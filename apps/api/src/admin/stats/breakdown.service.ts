import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { STATS_DB } from '../../stats-db.js';
import type { Period } from '../period.js';
import { COUNTS, LEFT, PERIOD, SECONDS, TRACKING } from './sql.js';

/** Les chiffres par événement, par cause et par personne. */
@Injectable()
export class StatsBreakdown {
  constructor(@Inject(STATS_DB) private readonly db: Pool) {}

  async events(p: Period, apps: string[] | null) {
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

  /** Une ligne par cause : une clé révoquée ne noie pas les autres problèmes. */
  async causes(p: Period, apps: string[] | null) {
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

  async topUsers(p: Period, apps: string[] | null) {
    const { rows } = await this.db.query(
      `SELECT n.app_id AS app, n.user_id AS "userId", ${COUNTS}, max(n.created_at) AS last
       FROM notifications n WHERE ${LEFT} AND ${PERIOD}
       GROUP BY 1, 2 ORDER BY count(*) DESC, last DESC LIMIT 8`,
      [p.from, p.to, apps],
    );
    return rows;
  }
}
