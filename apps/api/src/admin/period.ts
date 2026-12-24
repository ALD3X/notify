import { BadRequestException } from '@nestjs/common';
import { IsIn, IsISO8601, IsOptional, Matches } from 'class-validator';
import type { Pool } from 'pg';
import { timezone } from '../config.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INVALID_DAY = { message: "La date n'est pas valide." };

/** Une période toute faite, ou deux dates incluses (AAAA-MM-JJ). */
export class PeriodQuery {
  @IsOptional() @IsIn(['live', 'today', '7', '30', '90'])
  period?: string;

  @IsOptional() @IsISO8601({ strict: true }, INVALID_DAY) @Matches(DAY, INVALID_DAY)
  from?: string;

  @IsOptional() @IsISO8601({ strict: true }, INVALID_DAY) @Matches(DAY, INVALID_DAY)
  to?: string;
}

export type Bucket = 'minute' | 'hour' | 'day' | 'week';

export interface Period {
  from: Date;
  to: Date; // exclu, parfois dans le futur : la fin de la journée en cours
  /** Même durée juste avant, arrêtée au même moment pour rester comparable. */
  previousFrom: Date;
  previousTo: Date;
  /** Finesse du graphique. */
  bucket: Bucket;
}

/** Les jours sont ceux du fuseau du dashboard, Postgres gère l'heure d'été. */
export async function resolvePeriod(
  db: Pool,
  { period = '30', from, to }: PeriodQuery,
): Promise<Period> {
  if (period === 'live' && !from) {
    const { rows } = await db.query<Period>(
      `SELECT minute - interval '59 minutes' AS "from",
         minute + interval '1 minute' AS "to",
         minute - interval '119 minutes' AS "previousFrom",
         now() - interval '60 minutes' AS "previousTo",
         'minute' AS bucket
       FROM date_trunc('minute', now()) AS minute`,
    );
    return rows[0];
  }

  if (Boolean(from) !== Boolean(to)) {
    throw new BadRequestException('Indiquez une date de début et une date de fin.');
  }
  const length = period === 'today' ? 1 : Number(period);
  const { rows } = await db.query<Period & { days: number }>(
    `WITH days AS (
       SELECT COALESCE($2::date, today - $4::int + 1) AS first, COALESCE($3::date, today) AS last
       FROM (SELECT (now() AT TIME ZONE $1)::date AS today) AS t
     ), bounds AS (
       SELECT first::timestamp AS lo, (last + 1)::timestamp AS hi, last - first + 1 AS days,
         now() AT TIME ZONE $1 AS now
       FROM days
     )
     SELECT lo AT TIME ZONE $1 AS "from",
       hi AT TIME ZONE $1 AS "to",
       (lo - make_interval(days => days)) AT TIME ZONE $1 AS "previousFrom",
       (LEAST(hi, GREATEST(lo, now)) - make_interval(days => days)) AT TIME ZONE $1
         AS "previousTo",
       days
     FROM bounds`,
    [timezone(), from ?? null, to ?? null, length],
  );
  const { days, ...bounds } = rows[0];
  if (days < 1) {
    throw new BadRequestException('La date de début doit précéder la date de fin.');
  }
  if (days > 366) {
    throw new BadRequestException('La période couvre un an au plus.');
  }
  return { ...bounds, bucket: days <= 2 ? 'hour' : days <= 100 ? 'day' : 'week' };
}
