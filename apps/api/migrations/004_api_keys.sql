-- Plusieurs clés par app : on en change sans coupure, et on peut n'en révoquer qu'une.
CREATE TABLE api_keys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id       text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  name         text NOT NULL,
  hint         text NOT NULL, -- début de la clé, pour la reconnaître
  key_hash     text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX api_keys_app ON api_keys (app_id);

INSERT INTO api_keys (app_id, name, hint, key_hash)
SELECT id, 'Clé d''origine', '', api_key_hash FROM apps;

-- L'ancienne version lit encore cette colonne pendant le déploiement.
-- Une prochaine migration pourra la supprimer.
ALTER TABLE apps ALTER COLUMN api_key_hash DROP NOT NULL;
