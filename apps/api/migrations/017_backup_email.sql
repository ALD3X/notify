ALTER TABLE notifications ADD COLUMN via text; -- smtp : parti par le serveur de secours

CREATE INDEX notifications_via ON notifications (sent_at) WHERE via IS NOT NULL;
