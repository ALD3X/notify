import type { Pool } from 'pg';
import { hashKey } from './api-key.js';
import { timezone } from './config.js';
import { HISTORY } from './demo/history.js';
import { links, templates } from './demo/templates.js';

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

  await db.query(HISTORY, [timezone()]);
}
