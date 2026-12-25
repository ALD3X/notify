import { DRAWS } from './draws.js';

/** Ce que chaque message tiré au sort est devenu. */
export const HISTORY = `${DRAWS}
    messages AS (
      SELECT *, 'u' || ceil(power(random(), 1.5) * 400)::int AS user_id, CASE
        WHEN random() < fail_rate THEN 'failed'
        -- Une clé APNs révoquée avant-hier : tous les rappels échouent
        WHEN event = 'reminder' AND day < 2 THEN 'failed'
        WHEN channel = 'push' AND random() < 0.12 THEN 'skipped'
        ELSE 'sent'
      END AS status,
      -- Presque tous partent en une seconde, les autres après un nouvel essai
      CASE WHEN channel = 'inbox' THEN 0 WHEN random() < 0.985 THEN 0.25 - ln(1 - random()) * 0.7
        ELSE 5 + random() * 90 END AS delay
      FROM draws WHERE at < now()
    ),
    -- Le devenir de chaque email parti, comme SendGrid le raconterait. Microsoft ne dit rien.
    tracked AS (
      SELECT *, at + make_interval(secs => delay) AS sent_at,
        CASE WHEN event = 'invoice.sent' THEN 'microsoft' END AS via,
        CASE WHEN status = 'sent' AND channel = 'email' AND event <> 'invoice.sent'
          THEN random() END AS fate,
        make_interval(secs => 60 + power(random(), 3) * 40000) AS until_open
      FROM messages
    )
    INSERT INTO notifications
      (app_id, user_id, event, channel, idempotency_key, recipient, title, body, status, error,
       attempts, created_at, sent_at, delivered_at, opened_at, clicked_at, rejected_at, reject_reason,
       read_at, via, sender)
    SELECT app, user_id, event, channel, 'demo:' || gen_random_uuid(),
      CASE WHEN channel = 'email' AND day < 30 THEN user_id || '@exemple.fr' END, '', '', status,
      CASE status
        WHEN 'failed' THEN error
        WHEN 'skipped' THEN 'Aucun appareil enregistré'
      END,
      CASE WHEN delay < 5 THEN 1 ELSE 2 + (random() < 0.3)::int END,
      at,
      CASE WHEN status = 'sent' THEN sent_at END,
      CASE WHEN fate >= 0.013 THEN sent_at + make_interval(secs => 1 + random() * 11) END,
      CASE WHEN fate >= 0.45 AND at + until_open < now() THEN at + until_open END,
      CASE WHEN fate >= 0.88 AND at + until_open * 1.05 < now() THEN at + until_open * 1.05 END,
      CASE WHEN fate < 0.012 THEN sent_at + interval '4 seconds' END,
      CASE WHEN fate < 0.007 THEN 'Invalid Address' WHEN fate < 0.009 THEN 'Mailbox Unavailable'
        WHEN fate < 0.012 THEN 'Bounced Address' END,
      CASE WHEN channel = 'inbox' AND at + until_open < now() AND random() < 0.7 THEN at + until_open END,
      CASE WHEN status = 'sent' THEN via END,
      CASE WHEN via IS NOT NULL AND day < 30 THEN
        CASE WHEN random() < 0.6 THEN 'lea' ELSE 'paul' END || '@boutique.exemple.fr' END
    FROM tracked`;
