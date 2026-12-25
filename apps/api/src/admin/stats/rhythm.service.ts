import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../../config.js';
import { STATS_DB } from '../../stats-db.js';
import type { Period } from '../period.js';
import { DELAY_STEPS, LEFT, PERIOD, SECONDS } from './sql.js';

/** Quand partent les messages, et en combien de temps. */
@Injectable()
export class StatsRhythm {
  constructor(@Inject(STATS_DB) private readonly db: Pool) {}

  /** Envois par jour de la semaine (1 = lundi) et par heure, dès une semaine de données. */
  async hours(p: Period, apps: string[] | null) {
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
  async delays(p: Period, apps: string[] | null): Promise<number[]> {
    const { rows } = await this.db.query<{ step: number; count: number }>(
      `SELECT width_bucket(${SECONDS}, ${DELAY_STEPS}) AS step, count(*)::int AS count
       FROM notifications n WHERE ${LEFT} AND ${PERIOD} GROUP BY 1`,
      [p.from, p.to, apps],
    );
    return [0, 1, 2, 3, 4].map((s) => rows.find((r) => r.step === s)?.count ?? 0);
  }
}
