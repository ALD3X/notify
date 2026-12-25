-- Les groupes de l'entreprise qui donnent un rôle. Ils sont relus à chaque connexion.
CREATE TABLE sso_groups (
  group_id text NOT NULL, -- tel que l'envoie le fournisseur : un identifiant chez Microsoft
  role_id  uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  name     text NOT NULL, -- pour s'y retrouver dans le dashboard
  PRIMARY KEY (group_id, role_id)
);

-- Un rôle reçu d'un groupe part avec lui. Ceux donnés à la main restent.
ALTER TABLE user_roles ADD COLUMN by_group boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN by_group boolean NOT NULL DEFAULT false; -- venue par un groupe, sans invitation
