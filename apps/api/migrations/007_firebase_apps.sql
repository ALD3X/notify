-- Les apps que l'assistant du dashboard a enregistrées dans Firebase, avec leur fichier
-- de configuration. Rien de secret : ce fichier est livré avec l'app.
CREATE TABLE firebase_apps (
  app_id     text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  platform   text NOT NULL CHECK (platform IN ('web', 'android', 'ios')),
  project_id text NOT NULL, -- la configuration ne vaut que pour ce projet
  identifier text NOT NULL, -- package Android, bundle ID, ou nom de l'app web
  config     text NOT NULL,
  PRIMARY KEY (app_id, platform)
);

-- La clé publique Web Push vaut pour tout le projet Firebase, donc pour chaque app
-- qui le partage.
CREATE TABLE web_push_keys (
  project_id text PRIMARY KEY,
  public_key text NOT NULL
);
