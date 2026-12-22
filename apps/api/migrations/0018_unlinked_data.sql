-- Détacher un compte ne supprimait pas tout : notes École Directe et en-têtes de mails restaient en base.
-- Les données dont le compte n'est plus rattaché sont effacées (services/unlink.ts s'en charge désormais).
DELETE FROM ed_grades
 WHERE user_id NOT IN (SELECT user_id FROM identities WHERE provider = 'ecoledirecte');
DELETE FROM gmail_messages
 WHERE user_id NOT IN (SELECT user_id FROM identities WHERE provider = 'google');
DELETE FROM sync_state
 WHERE kind = 'ecoledirecte'
   AND user_id NOT IN (SELECT user_id FROM identities WHERE provider = 'ecoledirecte');
DELETE FROM sync_state
 WHERE kind = 'gmail'
   AND user_id NOT IN (SELECT user_id FROM identities WHERE provider = 'google');
