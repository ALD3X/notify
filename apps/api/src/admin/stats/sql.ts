import { READY_SINCE } from '../../schedule.js';

export type Point = { at: string; email: number; push: number; failed: number };

/** Un message prévu, ou renvoyé après un échec, n'attend que depuis cette date. */
export const SECONDS = `extract(epoch FROM n.sent_at - ${READY_SINCE})::float8`;

/** Bornes en secondes : moins de 1 s, 5 s, 30 s, 5 min, et au-delà. */
export const DELAY_STEPS = 'ARRAY[1, 5, 30, 300]::float8[]';

/** Parti vers la personne. La cloche n'envoie rien : elle se compte à part. */
export const LEFT = "n.status = 'sent' AND n.channel <> 'inbox'";

export const COUNTS = `
  count(*) FILTER (WHERE n.status = 'sent' AND n.channel = 'email')::int AS email,
  count(*) FILTER (WHERE n.status = 'sent' AND n.channel = 'push')::int AS push,
  count(*) FILTER (WHERE n.status = 'failed')::int AS failed`;

export const TRACKING = `
  -- Seul SendGrid raconte la suite. Ces emails-là n'auront jamais de nouvelles.
  count(*) FILTER (WHERE n.status = 'sent' AND n.via = 'microsoft')::int AS microsoft,
  count(*) FILTER (WHERE n.status = 'sent' AND n.via = 'smtp')::int AS backup,
  count(*) FILTER (WHERE n.delivered_at IS NOT NULL AND n.rejected_at IS NULL)::int AS delivered,
  count(n.opened_at)::int AS opened,
  count(n.clicked_at)::int AS clicked,
  count(n.rejected_at)::int AS rejected,
  count(n.complained_at)::int AS complained`;

// $1 et $2 = période, $3 = apps (null = toutes)
export const PERIOD = `n.created_at >= $1 AND n.created_at < $2
  AND ($3::text[] IS NULL OR n.app_id = ANY($3))`;
