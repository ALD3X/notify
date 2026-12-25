import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { BY_MICROSOFT } from '../../microsoft.service.js';
import { READY_SINCE } from '../../schedule.js';
import { STATS_DB } from '../../stats-db.js';
import type { Problem } from '../alert.js';
import { duration } from './words.js';

@Injectable()
export class WaitingChecks {
  constructor(@Inject(STATS_DB) private readonly statsDb: Pool) {}

  /** Des messages jamais essayés : la file est arrêtée, ou elle ne suit plus. */
  async waiting(): Promise<Problem[]> {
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

  /** Une suspension oubliée : des messages s'accumulent sans que personne ne le voie. */
  async paused(): Promise<Problem[]> {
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
}
