import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { STATS_DB } from '../../stats-db.js';
import { MINUTE } from '../../time.js';
import type { Problem } from '../alert.js';

export const USUAL = 20; // messages en trois heures, pour que leur absence veuille dire quelque chose

/** Un envoi qui s'emballe, ou le même message en boucle. */
@Injectable()
export class VolumeChecks {
  private readonly busiest = new Map<string, { count: number; until: number }>();

  constructor(@Inject(STATS_DB) private readonly statsDb: Pool) {}

  /** Beaucoup plus de messages que d'habitude : une boucle dans l'app, peut-être. */
  async volume(): Promise<Problem[]> {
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
  async repeats(): Promise<Problem[]> {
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
}
