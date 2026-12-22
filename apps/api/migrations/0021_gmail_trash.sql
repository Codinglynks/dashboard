-- Dossier « Corbeille » de Gmail pour les comptes déjà synchronisés ; relu à sa première ouverture.
INSERT OR IGNORE INTO gmail_labels (user_id, id, name, type)
SELECT user_id, 'TRASH', 'Corbeille', 'system' FROM gmail_labels WHERE id = 'INBOX';
