-- Acceptation de la politique de confidentialité (page /privacy) : date et version acceptées.
-- Les comptes qui existent déjà reçoivent NULL : ils doivent accepter à leur prochaine visite.
-- Les nouveaux comptes (invitation, premier administrateur) l'acceptent à leur création.
ALTER TABLE users ADD COLUMN privacy_accepted_at TEXT;
ALTER TABLE users ADD COLUMN privacy_version TEXT;
