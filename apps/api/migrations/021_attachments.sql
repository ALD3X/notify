-- Les pièces jointes des emails. Un fichier envoyé à cent personnes n'est gardé qu'une fois.
CREATE TABLE files (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id     text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  hash       text NOT NULL,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (app_id, hash)
);

CREATE TABLE notification_files (
  notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  position        smallint NOT NULL,
  name            text NOT NULL,
  type            text NOT NULL,
  size            int NOT NULL,
  file_id         uuid REFERENCES files(id) ON DELETE SET NULL, -- NULL : l'email est parti, le fichier est effacé
  PRIMARY KEY (notification_id, position)
);
CREATE INDEX notification_files_file ON notification_files (file_id) WHERE file_id IS NOT NULL;
