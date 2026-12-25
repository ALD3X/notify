/** Six mois d'envois tirés au sort : quel message, et quand. $1 : le fuseau horaire. */
export const DRAWS = `WITH events (app, event, channel, per_day, fail_rate, error) AS (VALUES
      ('boutique', 'order.paid', 'email', 42, 0.003, 'SendGrid 400 : Does not contain a valid address. (personalizations.0.to.0.email)'),
      ('boutique', 'order.shipped', 'email', 34, 0.003, 'SendGrid 400 : Does not contain a valid address. (personalizations.0.to.0.email)'),
      ('boutique', 'invoice.sent', 'email', 6, 0.003, 'Microsoft 365 ne trouve pas cette boîte (ErrorInvalidUser)'),
      ('boutique', 'order.shipped', 'push', 26, 0.004, 'The registration token is not a valid FCM registration token (messaging/invalid-argument)'),
      ('boutique', 'order.paid', 'inbox', 42, 0, NULL),
      ('boutique', 'order.shipped', 'inbox', 34, 0, NULL),
      ('boutique', 'cart.reminder', 'push', 7, 0.004, 'The registration token is not a valid FCM registration token (messaging/invalid-argument)'),
      ('agenda', 'reminder', 'push', 55, 0.004, 'clé APNs absente ou révoquée dans la console Firebase (messaging/third-party-auth-error)'),
      ('agenda', 'invitation', 'email', 9, 0.01, 'SendGrid 400 : Does not contain a valid address. (personalizations.0.to.0.email)'),
      ('colocation', 'expense.added', 'push', 12, 0.005, 'The registration token is not a valid FCM registration token (messaging/invalid-argument)'),
      ('colocation', 'rent.due', 'email', 3, 0.01, 'SendGrid 400 : Does not contain a valid address. (personalizations.0.to.0.email)')
    ),
    days AS (
      SELECT day, (now() AT TIME ZONE $1)::date - day AS date,
        -- Moins de messages le week-end, et un peu plus chaque mois
        CASE WHEN extract(isodow FROM (now() AT TIME ZONE $1)::date - day) > 5
          THEN 0.5 ELSE 1 END * (0.7 + random() * 0.6) * (1 - day / 600.0) AS activity
      FROM generate_series(0, 179) AS day
    ),
    draws AS (
      -- Une pointe le matin, une autre en fin d'après-midi
      SELECT e.*, day, (date + make_interval(secs => 3600 * CASE
          WHEN random() < 0.65 THEN 10.5 + (random() + random() + random() - 1.5) * 5
          ELSE 17.5 + (random() + random() + random() - 1.5) * 4 END)
        ) AT TIME ZONE $1 AS at
      FROM events e CROSS JOIN days
      CROSS JOIN LATERAL generate_series(1, (per_day * activity)::int)
      UNION ALL
      -- La dernière heure, pour la vue en temps réel
      SELECT e.*, 0, now() - make_interval(secs => random() * 3600)
      FROM events e CROSS JOIN LATERAL generate_series(1, GREATEST(1, per_day / 8))
    ),`;
