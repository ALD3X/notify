import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { STATS_DB } from '../../stats-db.js';
import type { Problem } from '../alert.js';
import { USUAL } from './volume.service.js';
import { duration, percent } from './words.js';

/** Ce que SendGrid dit des emails partis. */
@Injectable()
export class TrackingChecks {
  constructor(@Inject(STATS_DB) private readonly statsDb: Pool) {}

  /**
   * Une app qui se tait, à une heure où elle demande toujours des envois. Elle ne peut pas le
   * signaler elle-même : elle est arrêtée, ne joint plus le service, ou sa clé est révoquée.
   */
  async silence(): Promise<Problem[]> {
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
  async rejections(): Promise<Problem[]> {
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
}
