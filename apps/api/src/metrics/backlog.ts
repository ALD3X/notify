import { Pool } from 'pg';
import type { Channel, Status } from '../notify/notification.js';
import { READY_SINCE } from '../schedule.js';

export interface Settled {
  app: string;
  channel: Channel;
  status: Status;
  /** Secondes depuis le moment où il pouvait partir. */
  waited: number;
}

/** Ce qui attend et les alertes ouvertes, à l'instant. */
export async function readBacklog(db: Pool) {
  const [queue, others] = await Promise.all([
    db.query<{ channel: Channel; count: number; age: number }>(
      `SELECT n.channel, count(*)::int AS count,
         extract(epoch FROM now() - min(GREATEST(${READY_SINCE}, a.resumed_at)))::float8 AS age
       FROM notifications n JOIN apps a ON a.id = n.app_id
       WHERE n.status = 'queued' AND a.paused_at IS NULL AND (n.due_at IS NULL OR n.due_at <= now())
       GROUP BY n.channel`,
    ),
    db.query<{ paused: number; levels: Record<string, number> }>(
      `SELECT (SELECT count(*)::int FROM apps WHERE paused_at IS NOT NULL) AS paused,
         (SELECT jsonb_object_agg(l.level, (SELECT count(*) FROM alerts a
            WHERE a.resolved_at IS NULL AND a.level = l.level))
          FROM unnest(enum_range(NULL::alert_level)) AS l (level)) AS levels`,
    ),
  ]);
  const [{ paused, levels }] = others.rows;
  return { queue: queue.rows, paused, levels };
}
