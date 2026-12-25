-- Regrouper ce qui arrive en peu de temps : « 5 nouveaux commentaires » au lieu de 5 emails.
ALTER TABLE messages
  ADD COLUMN group_minutes int CHECK (group_minutes > 0), -- NULL : chacun part seul
  ADD COLUMN group_title   text,
  ADD CONSTRAINT messages_group CHECK ((group_minutes IS NULL) = (group_title IS NULL));

ALTER TABLE notifications
  ADD COLUMN groupable   boolean NOT NULL DEFAULT false, -- il attend ceux qui le suivent
  ADD COLUMN group_count int, -- le nombre de messages que réunit celui-ci
  ADD COLUMN group_id    uuid; -- celui qui le réunit, s'il n'est pas parti seul

CREATE INDEX notifications_groupable ON notifications (app_id, user_id, event, channel)
  WHERE status = 'queued' AND groupable;

-- Un état de plus : réuni avec un autre. NOT VALID évite de relire toutes les lignes.
ALTER TABLE notifications
  DROP CONSTRAINT notifications_status_check,
  ADD CONSTRAINT notifications_status_check
    CHECK (status IN ('queued', 'sent', 'grouped', 'skipped', 'refused', 'failed', 'canceled')) NOT VALID;
