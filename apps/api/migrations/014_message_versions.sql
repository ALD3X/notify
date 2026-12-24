-- Chaque état d'un message, pour revenir en arrière. Ils restent si le message est supprimé :
-- le recréer sous le même nom les retrouve.
CREATE TABLE message_versions (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  app_id   text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  event    text NOT NULL,
  content  jsonb NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  saved_by text -- NULL : l'état d'avant la première version
);
CREATE INDEX message_versions_event ON message_versions (app_id, event, id DESC);
