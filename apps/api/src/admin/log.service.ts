import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../config.js';
import { STATS_DB } from '../stats-db.js';
import { type PeriodQuery, resolvePeriod } from './period.js';

export const STATES = ['sent', 'rejected', 'failed', 'skipped', 'queued'] as const;

const CONDITIONS: Record<(typeof STATES)[number], string> = {
  sent: "n.status = 'sent' AND n.rejected_at IS NULL",
  rejected: 'n.rejected_at IS NOT NULL',
  failed: "n.status = 'failed'",
  skipped: "n.status = 'skipped'",
  queued: "n.status = 'queued'",
};

export interface LogFilter extends PeriodQuery {
  event?: string;
  channel?: string;
  state?: (typeof STATES)[number];
  /** Identifiant d'utilisateur ou adresse email, exacts. */
  search?: string;
  /** Dernière ligne de la page précédente. */
  before?: string;
  limit?: number;
}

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
         n.created_at AS "createdAt", n.sent_at AS "sentAt",
         n.delivered_at AS "deliveredAt", n.opened_at AS "openedAt",
         n.clicked_at AS "clickedAt", n.complained_at AS "complainedAt",
         n.rejected_at AS "rejectedAt"
       FROM notifications n
       WHERE n.created_at >= $1 AND n.created_at < $2
         AND ($3::text[] IS NULL OR n.app_id = ANY($3))
         AND ($4::text IS NULL OR n.event = $4)
         AND ($5::text IS NULL OR n.channel = $5)
         AND ($6::text IS NULL OR n.user_id = $6 OR lower(n.recipient) = lower($6))
         AND ($7::uuid IS NULL OR (n.created_at, n.id) <
           (SELECT b.created_at, b.id FROM notifications b WHERE b.id = $7))
         AND (${filter.state ? CONDITIONS[filter.state] : 'true'})
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT $8`,
      [
        period.from,
        period.to,
        apps,
        filter.event ?? null,
        filter.channel ?? null,
        filter.search ?? null,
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
