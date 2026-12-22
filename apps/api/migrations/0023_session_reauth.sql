-- Mot de passe confirmé pendant la session (secondes epoch) : exigé avant de modifier les méthodes de connexion.
ALTER TABLE sessions ADD COLUMN reauth_at_ts INTEGER;
