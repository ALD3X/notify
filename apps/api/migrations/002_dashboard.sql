CREATE TABLE users (
  email         text PRIMARY KEY,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  email      text NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE login_attempts (
  email text NOT NULL,
  at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_email ON login_attempts (email, at);

-- Stats par app et par période
CREATE INDEX notifications_stats ON notifications (app_id, created_at);
-- Derniers échecs et messages à remettre en file
CREATE INDEX notifications_open ON notifications (status, created_at)
  WHERE status IN ('queued', 'failed');
