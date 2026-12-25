-- La connexion au dashboard avec le compte de l'entreprise se règle dans le dashboard, et plus par
-- des variables d'environnement.
CREATE TABLE sso (
  -- draft : déposée, et pas encore essayée. Elle ne remplace live, que tout le monde utilise,
  -- qu'après une connexion réussie. Une seule ligne de chaque.
  state      text PRIMARY KEY CHECK (state IN ('draft', 'live')),
  issuer     text NOT NULL,
  client_id  text NOT NULL,
  secret     bytea NOT NULL, -- chiffré avec ENCRYPTION_KEY, comme les clés Firebase
  name       text NOT NULL, -- sur le bouton de connexion
  expires_on date, -- NULL : ce secret n'expire pas
  required   boolean NOT NULL DEFAULT false, -- les mots de passe ne marchent plus
  tested_at  timestamptz,
  saved_at   timestamptz NOT NULL DEFAULT now(),
  saved_by   text NOT NULL,
  CHECK (state = 'live' OR NOT required)
);
