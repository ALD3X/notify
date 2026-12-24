-- Les alertes : un problème repéré par le service, ou signalé par une app.

-- Du moins au plus grave : l'ordre permet de comparer deux niveaux.
CREATE TYPE alert_level AS ENUM ('log', 'warn', 'error', 'critical');

CREATE TABLE alerts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id          text REFERENCES apps(id) ON DELETE CASCADE, -- NULL : le service lui-même
  key             text NOT NULL, -- réunit les répétitions d'un même problème
  reported        boolean NOT NULL, -- signalée par l'app, et non repérée par le service
  level           alert_level NOT NULL,
  title           text NOT NULL,
  detail          text NOT NULL,
  count           int NOT NULL DEFAULT 1,
  opened_at       timestamptz NOT NULL DEFAULT now(),
  last_at         timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  acknowledged_by text,
  resolved_at     timestamptz,
  resolved_by     text, -- NULL : fermée toute seule
  forgotten       boolean NOT NULL DEFAULT false -- fermée faute de nouvelles, peut-être pas réglée
);
-- Un problème n'a qu'une alerte ouverte à la fois. Celles que signale une app restent à part :
-- elle ne peut pas en remplacer une du service en reprenant sa clé.
CREATE UNIQUE INDEX alerts_open ON alerts (COALESCE(app_id, ''), reported, key)
  WHERE resolved_at IS NULL;
CREATE INDEX alerts_resolved ON alerts (resolved_at) WHERE resolved_at IS NOT NULL;

-- Un salon Teams ou Slack, ou un autre service. Son adresse vaut un mot de passe : elle
-- est chiffrée avec ENCRYPTION_KEY, comme les clés Firebase.
CREATE TABLE alert_channels (
  id   uuid PRIMARY KEY,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('teams', 'slack', 'webhook')),
  url  bytea NOT NULL,
  host text NOT NULL -- la seule partie de l'adresse que le dashboard montre
);

-- Qui prévenir, de quoi, et comment
CREATE TABLE alert_rules (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  active         boolean NOT NULL DEFAULT true,
  level          alert_level NOT NULL, -- à partir de ce niveau
  everywhere     boolean NOT NULL, -- toutes les apps et le service, sinon alert_rule_apps
  service        boolean NOT NULL, -- le service lui-même
  after_minutes  int NOT NULL, -- attend, au cas où quelqu'un prenne l'alerte en charge
  repeat_minutes int, -- puis relance, tant que personne ne l'a fait
  by_email       boolean NOT NULL,
  by_push        boolean NOT NULL
);

CREATE TABLE alert_rule_apps (
  rule_id uuid NOT NULL REFERENCES alert_rules(id) ON DELETE CASCADE,
  app_id  text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  PRIMARY KEY (rule_id, app_id)
);

CREATE TABLE alert_rule_targets (
  rule_id    uuid NOT NULL REFERENCES alert_rules(id) ON DELETE CASCADE,
  role_id    uuid REFERENCES roles(id) ON DELETE CASCADE,
  email      text REFERENCES users(email) ON DELETE CASCADE,
  channel_id uuid REFERENCES alert_channels(id) ON DELETE CASCADE,
  CHECK (num_nonnulls(role_id, email, channel_id) = 1)
);
CREATE INDEX alert_rule_targets_rule ON alert_rule_targets (rule_id);

-- Ce que chaque règle a déjà annoncé d'une alerte
CREATE TABLE alert_notices (
  alert_id uuid NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  rule_id  uuid NOT NULL REFERENCES alert_rules(id) ON DELETE CASCADE,
  level    alert_level NOT NULL,
  sent_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (alert_id, rule_id)
);

-- Les messages à envoyer. Ici et pas dans BullMQ : ils partent même si Redis est tombé.
CREATE TABLE alert_deliveries (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id   uuid NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('opened', 'raised', 'reminder', 'resolved')),
  level      alert_level NOT NULL,
  via        text NOT NULL CHECK (via IN ('email', 'push', 'channel')),
  target     text NOT NULL, -- l'email de la personne, ou l'identifiant du salon
  created_at timestamptz NOT NULL DEFAULT now(),
  due_at     timestamptz NOT NULL DEFAULT now(),
  attempts   int NOT NULL DEFAULT 0,
  sent_at    timestamptz,
  error      text
);
-- Deux règles qui visent la même personne ne la préviennent qu'une fois.
CREATE UNIQUE INDEX alert_deliveries_once ON alert_deliveries (alert_id, kind, level, via, target)
  WHERE kind <> 'reminder';
CREATE INDEX alert_deliveries_due ON alert_deliveries (due_at) WHERE sent_at IS NULL;
CREATE INDEX alert_deliveries_target ON alert_deliveries (via, target, sent_at);

-- Les navigateurs où une personne reçoit les alertes
CREATE TABLE alert_devices (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email    text NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  name     text NOT NULL,
  endpoint text NOT NULL UNIQUE,
  p256dh   text NOT NULL,
  auth     text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);

-- Les réglages de tout le service, sur une seule ligne
CREATE TABLE settings (
  only_row         boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  email_from       text, -- l'expéditeur des alertes
  dashboard_url    text, -- pour les liens des alertes
  push_public_key  text, -- la clé Web Push du dashboard, créée au premier besoin
  push_private_key bytea
);
INSERT INTO settings DEFAULT VALUES;

-- Un point de départ : les administrateurs apprennent les erreurs par email, dès qu'un
-- expéditeur est choisi, et par push sur les navigateurs qu'ils ont ajoutés.
WITH rule AS (
  INSERT INTO alert_rules
    (name, level, everywhere, service, after_minutes, repeat_minutes, by_email, by_push)
  VALUES ('Erreurs, pour les administrateurs', 'error', true, true, 0, NULL, true, true)
  RETURNING id
)
INSERT INTO alert_rule_targets (rule_id, role_id)
SELECT rule.id, roles.id FROM rule CROSS JOIN roles WHERE roles.admin;
