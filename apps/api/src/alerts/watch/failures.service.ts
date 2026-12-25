import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { STATS_DB } from '../../stats-db.js';
import type { Problem } from '../alert.js';
import { many } from './words.js';

@Injectable()
export class FailureChecks {
  constructor(@Inject(STATS_DB) private readonly statsDb: Pool) {}

  /** Les échecs, et ce qui en est à un nouvel essai : une panne se voit avant l'abandon. */
  async failures(): Promise<Problem[]> {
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
}
