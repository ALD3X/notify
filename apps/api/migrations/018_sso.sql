-- L'identité d'une personne chez le fournisseur de connexion : son émetteur, puis son
-- identifiant. Une adresse email peut changer de main dans l'entreprise, pas cet identifiant.
ALTER TABLE users ADD COLUMN sso_subject text UNIQUE;
