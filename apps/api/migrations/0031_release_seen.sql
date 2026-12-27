-- Dernière release dont l'utilisateur a fermé les patch notes (tag Git). NULL : aucune ; les comptes existants
-- verront donc la première release publiée après leur création.
ALTER TABLE users ADD COLUMN release_seen TEXT;
