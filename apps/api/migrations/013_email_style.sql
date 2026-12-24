-- L'habillage des emails d'une app.
ALTER TABLE apps
  ADD COLUMN site_url     text, -- https://boutique.fr, pour compléter /commandes/42
  ADD COLUMN reply_to     text,
  ADD COLUMN email_color  text NOT NULL DEFAULT '#17223e',
  ADD COLUMN email_footer text NOT NULL DEFAULT '';

CREATE TABLE logos (
  app_id     text PRIMARY KEY REFERENCES apps(id) ON DELETE CASCADE,
  type       text NOT NULL,
  width      int NOT NULL,
  height     int NOT NULL,
  data       bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Un email en texte simple reçoit cet habillage. Un email en HTML part tel quel, comme ceux
-- écrits avant cette migration.
ALTER TABLE templates
  ADD COLUMN format text NOT NULL DEFAULT 'html' CHECK (format IN ('text', 'html')),
  ADD COLUMN button text;
ALTER TABLE notifications
  ADD COLUMN format text NOT NULL DEFAULT 'html',
  ADD COLUMN button text;
