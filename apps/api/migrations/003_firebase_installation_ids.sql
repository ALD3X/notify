-- Firebase remplace les tokens d'enregistrement par des « installation IDs » (FID).
-- Les deux s'envoient par un champ différent, il faut donc savoir lequel on a.
ALTER TABLE device_tokens ADD COLUMN is_fid boolean NOT NULL DEFAULT false;
