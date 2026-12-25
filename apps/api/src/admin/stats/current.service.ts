import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PLANNED, READY_SINCE } from '../../schedule.js';
import { STATS_DB } from '../../stats-db.js';

/** Ce qui vaut maintenant, quelle que soit la période. */
@Injectable()
export class StatsCurrent {
  constructor(@Inject(STATS_DB) private readonly db: Pool) {}

  /** L'attente en ce moment, quelle que soit la période affichée. */
  async queue(apps: string[] | null) {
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

  async devices(apps: string[] | null) {
    const { rows } = await this.db.query(
      `SELECT count(*)::int AS total, count(DISTINCT (app_id, user_id))::int AS users
       FROM device_tokens WHERE $1::text[] IS NULL OR app_id = ANY($1)`,
      [apps],
    );
    return rows[0];
  }
}
