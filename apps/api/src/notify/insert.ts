import { fill } from '../fill.js';
import type { Recipient } from './accepted.js';
import { REFUSED, type Status } from './notification.js';
import type { Planned } from './plan.js';
import type { NotifyRequest } from './writer.service.js';

export interface Inserted {
  id: string;
  key: string;
  status: Status;
  dueAt: Date;
  planned: boolean;
  /** Faux si ce message existait déjà. */
  fresh: boolean;
}

export const SLICE = 100;

/** En cas de doublon, on récupère la ligne existante au lieu d'en créer une. */
export const INSERT = `
  WITH input AS (
    SELECT i.*, COALESCE(g.due_at, $7::timestamptz) AS due
    FROM json_to_recordset($4::json) AS i (key text, "user" text, recipient text, title text,
      body text, data jsonb, button text, link text, refused boolean)
    -- Un groupe attend déjà : celui-ci part avec lui, à la même heure.
    LEFT JOIN LATERAL (
      SELECT min(q.due_at) AS due_at FROM notifications q
      WHERE $12 AND q.app_id = $1 AND q.user_id = i."user" AND q.event = $2 AND q.channel = $3
        AND q.status = 'queued' AND q.groupable AND q.group_count IS NULL AND q.due_at > now()
        AND q.recipient IS NOT DISTINCT FROM i.recipient AND q.sender IS NOT DISTINCT FROM $11
    ) AS g ON true
  )
  INSERT INTO notifications
    (app_id, event, channel, user_id, idempotency_key, recipient, title, body, data, button, link,
     anytime, send_at, due_at, format, sender, groupable, expires_at, sent_at, status, error)
  SELECT $1, $2, $3, i."user", i.key, i.recipient, i.title, i.body, i.data, i.button, i.link,
    $5, $6::timestamptz, i.due, $9, $11, $12, e.at,
    CASE WHEN $10 AND NOT i.refused THEN now() END,
    CASE WHEN i.refused THEN 'refused' WHEN i.due > e.at THEN 'canceled' WHEN $10 THEN 'sent'
      ELSE 'queued' END,
    CASE WHEN i.refused THEN '${REFUSED}'
      WHEN i.due > e.at THEN 'Périmé avant la prochaine ouverture des envois' END
  FROM input i
  CROSS JOIN (SELECT GREATEST(now(), $6) + make_interval(secs => $8) AS at) AS e
  ON CONFLICT (app_id, idempotency_key, channel)
    DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
  RETURNING id, idempotency_key AS key, status, due_at AS "dueAt", due_at > now() AS planned,
    xmax = 0 AS fresh`;

/** Les paramètres d'INSERT : ce qui vaut pour tous, et une ligne par personne. */
export function insertValues(request: NotifyRequest, t: Planned, recipients: Recipient[]) {
  const input = recipients.map(({ userId, email, data = {}, key }) => {
    const { title, body, button, link } = fill(t, data);
    const recipient = t.channel === 'email' ? email : null;
    const refused = request.refusals.has(`${t.channel} ${userId}`);
    return { key, user: userId, recipient, title, body, data, button, link, refused };
  });
  return [
    request.appId,
    request.event,
    t.channel,
    JSON.stringify(input),
    t.anytime,
    request.sendAt,
    t.dueAt,
    request.ttl,
    t.format,
    // Rien à envoyer : le message est dans la cloche dès maintenant, sauf s'il doit attendre.
    t.channel === 'inbox' && !t.paused && t.dueAt.getTime() <= Date.now(),
    t.channel === 'email' ? request.sender : null,
    t.groupable,
  ];
}
