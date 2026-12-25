-- La page à ouvrir depuis un message : /commandes/{{numero}}, ou une adresse complète.
ALTER TABLE messages ADD COLUMN link text;
ALTER TABLE notifications ADD COLUMN link text;
