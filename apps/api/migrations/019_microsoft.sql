-- L'envoi d'emails par Microsoft 365 : depuis une adresse partagée, ou au nom d'une personne.

-- L'inscription du service dans l'annuaire Microsoft de l'entreprise. Une seule ligne, ou aucune.
CREATE TABLE microsoft (
  only_row   boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  tenant     text NOT NULL,
  client_id  text NOT NULL,
  secret     bytea NOT NULL, -- chiffré avec ENCRYPTION_KEY, comme les clés Firebase
  expires_on date NOT NULL,
  object_id  text, -- celui du service dans l'annuaire, que demandent les commandes d'Exchange
  everywhere boolean NOT NULL, -- il peut écrire depuis toutes les boîtes de l'entreprise
  tested_at  timestamptz, -- le dernier essai réussi
  saved_at   timestamptz NOT NULL DEFAULT now(),
  saved_by   text NOT NULL
);

ALTER TABLE apps
  ADD COLUMN email_provider text NOT NULL DEFAULT 'sendgrid'
    CHECK (email_provider IN ('sendgrid', 'microsoft')),
  -- Les adresses depuis lesquelles l'app peut écrire par Microsoft. @exemple.fr : tout le domaine.
  ADD COLUMN senders text[] NOT NULL DEFAULT '{}';

-- La boîte Microsoft que l'app a choisie pour cet email. NULL : l'expéditeur de l'app.
ALTER TABLE notifications ADD COLUMN sender text;
CREATE INDEX notifications_sender ON notifications (lower(sender)) WHERE sender IS NOT NULL;

-- Le rythme de chaque boîte, que Microsoft limite. next_at avance à chaque email.
CREATE TABLE mailboxes (
  address text PRIMARY KEY,
  next_at timestamptz NOT NULL
);
