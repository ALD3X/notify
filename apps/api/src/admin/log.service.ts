import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../config.js';
import { PLANNED } from '../schedule.js';
import { STATS_DB } from '../stats-db.js';
import { CONDITIONS, type LogFilter, MATCHES, matching, RESENDABLE } from './log-matching.js';
import { resolvePeriod } from './period.js';

/**
 * Le journal des envois. Il ne montre pas le contenu des messages, qui peut contenir
 * un code ou un lien de réinitialisation.
 */
@Injectable()
export class LogService {
  constructor(@Inject(STATS_DB) private readonly db: Pool) {}

  /** apps : celles que la personne peut lire, ou null pour toutes. */
  async list({ limit = 50, ...filter }: LogFilter, apps: string[] | null) {
    const period = await resolvePeriod(this.db, filter);
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT n.id, n.app_id AS app, n.event, n.channel, n.user_id AS "userId", n.recipient,
         n.status, n.error, n.attempts, n.reject_reason AS "rejectReason",
         n.created_at AS "createdAt", n.queued_at AS "queuedAt", n.sent_at AS "sentAt",
         n.send_at AS "sendAt", n.due_at AS "dueAt", ${PLANNED} AS planned,
         n.delivered_at AS "deliveredAt", n.opened_at AS "openedAt",
         n.clicked_at AS "clickedAt", n.complained_at AS "complainedAt",
         n.rejected_at AS "rejectedAt", n.read_at AS "readAt", n.via, n.sender,
         n.groupable, n.group_count AS "groupCount",
         (SELECT array_agg(nf.name ORDER BY nf.position) FROM notification_files nf
           WHERE nf.notification_id = n.id) AS files,
         ${RESENDABLE} AS resendable
       FROM notifications n
       WHERE ${MATCHES}
         AND ($7::uuid IS NULL OR (n.created_at, n.id) <
           (SELECT b.created_at, b.id FROM notifications b WHERE b.id = $7))
         AND (${filter.state ? CONDITIONS[filter.state] : 'true'})
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT $8`,
      [
        ...matching(period, filter, apps),
        filter.before ?? null,
        limit + 1, // une de plus, pour savoir s'il y a une suite
      ],
    );
    const page = rows.slice(0, limit);
    return {
      rows: page,
      next: rows.length > limit ? page.at(-1)?.id : null,
      period,
      timezone: timezone(),
    };
  }
}
