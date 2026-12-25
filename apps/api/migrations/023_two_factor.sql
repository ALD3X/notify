-- La double authentification des comptes locaux : un code à 6 chiffres, donné par un téléphone.
ALTER TABLE users
  ADD COLUMN totp_secret    bytea, -- chiffré avec ENCRYPTION_KEY. NULL : pas de second facteur
  ADD COLUMN totp_pending   bytea, -- montré à la personne, qui n'a pas encore donné de code
  ADD COLUMN totp_step      bigint, -- le dernier code accepté : aucun ne sert deux fois
  ADD COLUMN recovery_codes text[] NOT NULL DEFAULT '{}'; -- leurs empreintes, chacun sert une fois

-- Avec le compte de l'entreprise, c'est elle qui demande ou non un second facteur.
ALTER TABLE sessions
  ADD COLUMN via text NOT NULL DEFAULT 'password' CHECK (via IN ('password', 'sso'));
UPDATE sessions SET via = 'sso'
WHERE email IN (SELECT email FROM users WHERE password_hash IS NULL);

-- Le mot de passe est bon, il manque le code.
CREATE TABLE login_challenges (
  token_hash text PRIMARY KEY,
  email      text NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

-- Qui doit l'activer, parmi les personnes qui se connectent avec un mot de passe.
ALTER TABLE settings ADD COLUMN two_factor text NOT NULL DEFAULT 'admins'
  CHECK (two_factor IN ('optional', 'admins', 'everyone'));
