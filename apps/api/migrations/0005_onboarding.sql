-- Assistant de première connexion : état stocké côté serveur, lu avec la session (même jointure sur `users`).
--
-- onboarding_status : 'idle' = jamais proposé, 'pending' = en cours, 'completed' = terminé, 'dismissed' = quitté.
--   Les comptes qui existent déjà reçoivent 'idle' (valeur par défaut) : l'assistant ne s'ouvre jamais de lui-même
--   pour eux, aucun UPDATE de rattrapage n'est nécessaire. Ils le lancent depuis les Paramètres, ou un administrateur
--   le leur relance. Les nouveaux comptes (invitation, premier administrateur) sont créés en 'pending' par l'API.
-- onboarding_step : dernière étape atteinte (NULL = pas encore commencé).
-- onboarding_skipped : tableau JSON des étapes passées.
-- home_page : page d'accueil choisie ('dashboard', 'homeworks', 'agenda', 'grades', 'messaging', 'gmail') ; validée
--   par l'API, l'application retombe sur le tableau de bord si la page n'est pas disponible.
ALTER TABLE users ADD COLUMN onboarding_status TEXT NOT NULL DEFAULT 'idle'
  CHECK (onboarding_status IN ('idle', 'pending', 'completed', 'dismissed'));
ALTER TABLE users ADD COLUMN onboarding_step TEXT;
ALTER TABLE users ADD COLUMN onboarding_skipped TEXT NOT NULL DEFAULT '[]';
ALTER TABLE users ADD COLUMN onboarding_started_at TEXT;
ALTER TABLE users ADD COLUMN onboarding_completed_at TEXT;
ALTER TABLE users ADD COLUMN home_page TEXT NOT NULL DEFAULT 'dashboard';
