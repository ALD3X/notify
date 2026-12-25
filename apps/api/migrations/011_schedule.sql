-- Horaires d'envoi de l'app, dans le fuseau du service. NULL : à toute heure.
ALTER TABLE apps
  ADD COLUMN opens_at  time DEFAULT '08:00',
  ADD COLUMN closes_at time DEFAULT '18:00',
  ADD CONSTRAINT apps_hours
    CHECK ((opens_at IS NULL) = (closes_at IS NULL) AND opens_at < closes_at);

-- Ce qui vaut pour un message entier, quels que soient ses canaux. Une ligne peut manquer :
-- pendant le déploiement, l'ancienne version écrit encore dans templates sans la créer.
CREATE TABLE messages (
  app_id  text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  event   text NOT NULL,
  anytime boolean NOT NULL DEFAULT false, -- part même en dehors des horaires
  PRIMARY KEY (app_id, event)
);
INSERT INTO messages (app_id, event) SELECT DISTINCT app_id, event FROM templates;

ALTER TABLE notifications
  ADD COLUMN send_at timestamptz, -- date demandée par l'app
  ADD COLUMN due_at  timestamptz, -- quand il peut partir, d'après cette date et les horaires
  ADD COLUMN anytime boolean NOT NULL DEFAULT false;
