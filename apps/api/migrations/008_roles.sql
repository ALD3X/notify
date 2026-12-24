-- Qui peut faire quoi dans le dashboard. Une personne a un ou plusieurs rôles, et un rôle
-- donne des droits sur des apps. Le droit d'administration ouvre la gestion des personnes
-- et des rôles. Il donne aussi accès à tout : qui peut s'attribuer n'importe quel rôle a
-- déjà tous les droits.
CREATE TABLE roles (
  id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name  text NOT NULL,
  admin boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX roles_name ON roles (lower(name));

CREATE TABLE permissions (
  role_id    uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  app_id     text REFERENCES apps(id) ON DELETE CASCADE, -- NULL : toutes, y compris les prochaines
  can_read   boolean NOT NULL,
  can_write  boolean NOT NULL,
  can_delete boolean NOT NULL
);
CREATE UNIQUE INDEX permissions_app ON permissions (role_id, COALESCE(app_id, ''));

CREATE TABLE user_roles (
  email   text NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (email, role_id)
);
CREATE INDEX user_roles_role ON user_roles (role_id);

-- Jusqu'ici, chaque compte pouvait tout faire. Rien ne change pour eux.
INSERT INTO roles (name, admin) VALUES ('Administrateur', true);
INSERT INTO user_roles (email, role_id) SELECT u.email, r.id FROM users u CROSS JOIN roles r;

-- Une personne invitée choisit son mot de passe elle-même : elle n'en a pas encore.
ALTER TABLE users
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD COLUMN last_login_at timestamptz;

-- Le lien pour choisir ce mot de passe sert une fois. Seule son empreinte est gardée.
CREATE TABLE invitations (
  email      text PRIMARY KEY REFERENCES users(email) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);

-- Qui a fait quoi. Sans lien vers les apps ni les personnes : l'historique leur survit.
CREATE TABLE history (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at     timestamptz NOT NULL DEFAULT now(),
  email  text NOT NULL,
  action text NOT NULL,
  app_id text,
  target text, -- le message, la clé, la personne ou le rôle concerné
  detail text
);
