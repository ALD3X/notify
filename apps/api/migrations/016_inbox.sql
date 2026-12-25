-- Un canal de plus : la cloche, dans l'app elle-même.
ALTER TABLE templates
  DROP CONSTRAINT templates_channel_check,
  ADD CONSTRAINT templates_channel_check CHECK (channel IN ('email', 'push', 'inbox'));

ALTER TABLE notifications ADD COLUMN read_at timestamptz; -- lu dans la cloche

-- Ce qu'affiche la cloche d'une personne, du plus récent au plus ancien.
CREATE INDEX notifications_inbox ON notifications (app_id, user_id, sent_at DESC, id DESC)
  WHERE channel = 'inbox' AND status = 'sent';
