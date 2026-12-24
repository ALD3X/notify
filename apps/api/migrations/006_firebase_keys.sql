-- Clé Firebase déposée depuis le dashboard. La partie secrète est chiffrée avec
-- ENCRYPTION_KEY : une copie de la base ne suffit pas pour envoyer des push.
CREATE TABLE firebase_keys (
  app_id       text PRIMARY KEY REFERENCES apps(id) ON DELETE CASCADE,
  project_id   text NOT NULL,
  client_email text NOT NULL,
  key_id       text, -- pour retrouver la clé dans Google Cloud
  private_key  bytea NOT NULL,
  added_by     text NOT NULL,
  added_at     timestamptz NOT NULL DEFAULT now()
);
