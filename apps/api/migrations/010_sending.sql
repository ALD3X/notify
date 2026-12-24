-- Garder la main sur les envois d'une app.
ALTER TABLE apps
  ADD COLUMN paused_at    timestamptz, -- ses messages attendent
  ADD COLUMN paused_by    text, -- NULL : suspendue par sa limite
  ADD COLUMN resumed_at   timestamptz, -- la limite repart de zéro à la reprise
  ADD COLUMN hourly_limit int CHECK (hourly_limit > 0); -- NULL : sans limite

ALTER TABLE notifications
  ADD COLUMN queued_at  timestamptz, -- quand une personne l'a renvoyé, après un échec
  ADD COLUMN expires_at timestamptz; -- ensuite, il n'a plus d'intérêt

-- Un état de plus : abandonné, périmé ou effacé avant de partir. NOT VALID évite de relire
-- toutes les lignes, qui resteraient bloquées ce temps-là. Elles respectent déjà la règle.
ALTER TABLE notifications
  DROP CONSTRAINT notifications_status_check,
  ADD CONSTRAINT notifications_status_check
    CHECK (status IN ('queued', 'sent', 'skipped', 'failed', 'canceled')) NOT VALID;

-- Combien de messages une app a déjà en attente : c'est ce qui décide de leur tour.
CREATE INDEX notifications_queued ON notifications (app_id, channel) WHERE status = 'queued';
