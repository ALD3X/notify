-- Le nom sous lequel une personne peut refuser ce message. NULL : il part toujours.
ALTER TABLE messages ADD COLUMN label text;

-- Ce que les personnes ont refusé. Sans ligne, le message leur est envoyé.
CREATE TABLE opt_outs (
  app_id     text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id    text NOT NULL,
  event      text NOT NULL,
  channel    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, user_id, event, channel)
);

-- Un état de plus : refusé par la personne. NOT VALID évite de relire toutes les lignes.
ALTER TABLE notifications
  DROP CONSTRAINT notifications_status_check,
  ADD CONSTRAINT notifications_status_check
    CHECK (status IN ('queued', 'sent', 'skipped', 'refused', 'failed', 'canceled')) NOT VALID;

-- Chiffre les liens de désinscription. Ils doivent marcher aussi longtemps que les emails se
-- gardent : cette clé ne change donc pas avec ENCRYPTION_KEY.
ALTER TABLE settings ADD COLUMN link_key bytea NOT NULL
  DEFAULT decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
