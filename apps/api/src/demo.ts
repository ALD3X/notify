import type { Pool } from 'pg';
import { hashKey } from './api-key.js';
import { timezone } from './config.js';

/** app, événement, canal, titre, contenu, bouton */
const templates = [
  [
    'boutique',
    'order.paid',
    'email',
    'Commande {{numero}} confirmée',
    'Bonjour {{prenom}},\n\nMerci pour votre commande **{{numero}}** de {{montant}}. Nous la préparons.',
    'Voir ma commande',
  ],
  [
    'boutique',
    'order.shipped',
    'email',
    'Commande {{numero}} expédiée',
    'Bonjour {{prenom}},\n\nVotre commande **{{numero}}** est en route. Livraison prévue sous 48 heures.',
    'Suivre mon colis',
  ],
  [
    'boutique',
    'invoice.sent',
    'email',
    'Votre facture, commande {{numero}}',
    'Bonjour {{prenom}},\n\nVoici la facture de votre commande **{{numero}}**. Une question\u00a0? Répondez simplement à cet email.',
  ],
  ['boutique', 'order.shipped', 'push', 'Colis expédié', 'La commande {{numero}} est en route.'],
  ['boutique', 'cart.reminder', 'push', 'Votre panier vous attend', '{{articles}} articles sont toujours réservés.'],
  ['boutique', 'order.paid', 'inbox', 'Commande confirmée', 'Nous préparons la commande {{numero}}.'],
  ['boutique', 'order.shipped', 'inbox', 'Colis expédié', 'La commande {{numero}} est en route.'],
  ['agenda', 'reminder', 'push', '{{titre}}', 'Dans {{minutes}} minutes'],
  [
    'agenda',
    'invitation',
    'email',
    'Invitation : {{titre}}',
    '{{organisateur}} vous invite à « {{titre}} », le {{date}}.',
  ],
  ['colocation', 'expense.added', 'push', 'Nouvelle dépense', '{{prenom}} a ajouté {{montant}}'],
  ['colocation', 'rent.due', 'email', 'Loyer de {{mois}}', 'Votre part du loyer est de **{{montant}}**.'],
];

/** Les pages de demo-app où mènent ses messages. */
const links = [
  ['order.paid', '/commandes/{{numero}}', null],
  ['order.shipped', '/commandes/{{numero}}', null],
  ['cart.reminder', '/panier', 'Rappels de panier'],
];

/** Trois apps fictives et six mois d'historique, pour essayer le dashboard. */
export async function demo(db: Pool) {
  if (process.env.DRY_RUN !== 'true') {
    throw new Error('Commande réservée aux tests : il faut DRY_RUN=true');
  }
  await db.query(`
    INSERT INTO apps (id, email_from)
    SELECT id, initcap(id) || ' <no-reply@' || id || '.exemple.fr>'
    FROM unnest(ARRAY['boutique', 'agenda', 'colocation']) AS id
    ON CONFLICT (id) DO NOTHING`);
  // La boutique de démo doit répondre même le soir. Les autres gardent les horaires habituels.
  // Ses vendeurs écrivent aux clients depuis leur propre boîte.
  await db.query(
    `UPDATE apps SET opens_at = NULL, closes_at = NULL,
       site_url = COALESCE(site_url, 'http://localhost:3102'),
       senders = CASE WHEN senders = '{}' THEN '{@boutique.exemple.fr}' ELSE senders END
     WHERE id = 'boutique'`,
  );
  for (const [app, event, channel, title, body, button = null] of templates) {
    await db.query(
      `INSERT INTO templates (app_id, event, channel, title, body, button, format)
       VALUES ($1, $2, $3, $4, $5, $6, 'text') ON CONFLICT DO NOTHING`,
      [app, event, channel, title, body, button],
    );
  }
  for (const link of links) {
    await db.query(
      `INSERT INTO messages (app_id, event, link, label) VALUES ('boutique', $1, $2, $3)
       ON CONFLICT (app_id, event) DO UPDATE SET link = COALESCE(messages.link, EXCLUDED.link),
         label = COALESCE(messages.label, EXCLUDED.label)`,
      link,
    );
  }
  // Définie dans docker-compose.yml seulement : c'est la clé de demo-app.
  if (process.env.DEMO_API_KEY) {
    await db.query(
      `INSERT INTO api_keys (app_id, name, hint, key_hash)
       VALUES ('boutique', 'demo-app', $1, $2) ON CONFLICT DO NOTHING`,
      [process.env.DEMO_API_KEY.slice(0, 9), hashKey(process.env.DEMO_API_KEY)],
    );
  }

  await db.query(`
    INSERT INTO device_tokens (app_id, token, user_id, is_fid)
    SELECT app, 'demo-' || app || '-' || n, 'u' || n, true
    FROM (VALUES ('boutique', 310), ('agenda', 352), ('colocation', 96)) AS a (app, devices)
    CROSS JOIN generate_series(1, devices) AS n
    ON CONFLICT DO NOTHING`);

  await db.query(
    `WITH events (app, event, channel, per_day, fail_rate, error) AS (VALUES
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
    ),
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
    FROM tracked`,
    [timezone()],
  );
}
