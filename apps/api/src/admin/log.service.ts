import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { timezone } from '../config.js';
import { PLANNED } from '../schedule.js';
import { STATS_DB } from '../stats-db.js';
import { type Period, type PeriodQuery, resolvePeriod } from './period.js';

export const STATES = [
  'sent',
  'grouped',
  'rejected',
  'failed',
  'skipped',
  'refused',
  'queued',
  'canceled',
] as const;

const CONDITIONS: Record<(typeof STATES)[number], string> = {
  sent: "n.status = 'sent' AND n.rejected_at IS NULL",
  grouped: "n.status = 'grouped'",
  rejected: 'n.rejected_at IS NOT NULL',
  failed: "n.status = 'failed'",
  skipped: "n.status = 'skipped'",
  refused: "n.status = 'refused'",
  queued: "n.status = 'queued'",
  canceled: "n.status = 'canceled'",
};

/** Un échec dont le contenu existe encore et garde son intérêt. */
export const RESENDABLE = `(n.status = 'failed' AND n.body <> ''
  AND (n.expires_at IS NULL OR n.expires_at > now()))`;

/** Les filtres du journal, de $1 à $6. */
export const MATCHES = `n.created_at >= $1 AND n.created_at < $2
  AND ($3::text[] IS NULL OR n.app_id = ANY($3))
  AND ($4::text IS NULL OR n.event = $4)
  AND ($5::text IS NULL OR n.channel = $5)
  -- À part, pour passer par les index des personnes au lieu de relire toute la période.
  AND ($6::text IS NULL OR n.id = ANY(ARRAY(
    SELECT id FROM notifications WHERE user_id = $6
    UNION SELECT id FROM notifications WHERE lower(recipient) = lower($6)
    UNION SELECT id FROM notifications WHERE lower(sender) = lower($6))))`;

export const matching = (period: Period, filter: LogFilter, apps: string[] | null) => [
  period.from,
  period.to,
  apps,
  filter.event ?? null,
  filter.channel ?? null,
  filter.search ?? null,
];

export interface LogFilter extends PeriodQuery {
  event?: string;
  channel?: string;
  state?: (typeof STATES)[number];
  /** Identifiant d'utilisateur, ou adresse email qui reçoit ou qui envoie. Exacts. */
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
