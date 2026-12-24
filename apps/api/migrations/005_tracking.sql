-- Nombre d'essais, puis suivi des emails après leur départ (webhook de SendGrid).
ALTER TABLE notifications
  ADD COLUMN attempts      smallint NOT NULL DEFAULT 0,
  ADD COLUMN delivered_at  timestamptz,
  ADD COLUMN opened_at     timestamptz,
  ADD COLUMN clicked_at    timestamptz,
  ADD COLUMN complained_at timestamptz,
  ADD COLUMN rejected_at   timestamptz,
  ADD COLUMN reject_reason text;

-- KPI et journal de toutes les apps, recherche par utilisateur ou par adresse
CREATE INDEX notifications_recent ON notifications (created_at, id);
CREATE INDEX notifications_user ON notifications (user_id, created_at);
CREATE INDEX notifications_recipient ON notifications (lower(recipient))
  WHERE recipient IS NOT NULL;
