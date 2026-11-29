-- Tâches liées à un devoir École Directe (« Réviser pour ce contrôle ») : la tâche s'affiche dans le
-- Cahier de textes le jour du devoir, juste après lui. Référence au format `{élève}:{idDevoir}`.
ALTER TABLE tasks ADD COLUMN linked_ref TEXT;
ALTER TABLE tasks ADD COLUMN linked_date TEXT;
ALTER TABLE tasks ADD COLUMN linked_subject TEXT;
