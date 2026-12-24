CREATE TABLE IF NOT EXISTS apps (
  id           text PRIMARY KEY,
  api_key_hash text NOT NULL UNIQUE,
  email_from   text NOT NULL
);

CREATE TABLE IF NOT EXISTS device_tokens (
  app_id     text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  token      text NOT NULL,
  user_id    text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, token)
);
CREATE INDEX IF NOT EXISTS device_tokens_user ON device_tokens (app_id, user_id);

-- title = objet de l'email ou titre du push. Variables : {{nom}}
CREATE TABLE IF NOT EXISTS templates (
  app_id  text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  event   text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email', 'push')),
  title   text NOT NULL,
  body    text NOT NULL,
  PRIMARY KEY (app_id, event, channel)
);

CREATE TABLE IF NOT EXISTS notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id          text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id         text NOT NULL,
  event           text NOT NULL,
  channel         text NOT NULL,
  idempotency_key text NOT NULL,
  recipient       text,
  title           text NOT NULL,
  body            text NOT NULL,
  data            jsonb NOT NULL DEFAULT '{}',
  status          text NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'sent', 'skipped', 'failed')),
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz,
  UNIQUE (app_id, idempotency_key, channel)
);
