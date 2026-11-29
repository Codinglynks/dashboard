-- Les devoirs École Directe ne sont plus copiés en tâches : le Cahier de textes les affiche en direct
-- (les tâches du panel y sont fusionnées). Les copies importées par l'ancienne synchronisation sont
-- supprimées, y compris celles déjà planifiées (choix validé) : les événements Google Calendar créés
-- restent dans l'agenda Google. Les tâches manuelles et Gmail ne sont pas touchées.
--
-- Comptage avant application en production :
--   SELECT user_id, COUNT(*) AS taches, SUM(calendar_event_id IS NOT NULL) AS planifiees
--     FROM tasks WHERE source = 'ecoledirecte' GROUP BY user_id;
DELETE FROM tasks WHERE source = 'ecoledirecte';
