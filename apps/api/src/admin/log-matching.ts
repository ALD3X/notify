import type { Period, PeriodQuery } from './period.js';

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

export const CONDITIONS: Record<(typeof STATES)[number], string> = {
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
