-- Les notes École Directe sont désormais chiffrées (AES-256, ENCRYPTION_KEY) comme les jetons : seuls
-- l'utilisateur, la référence et l'élève restent en clair. Le cache en clair est supprimé ; il est
-- reconstitué chiffré à la synchronisation suivante.
DROP TABLE ed_grades;

CREATE TABLE ed_grades (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  ref        TEXT NOT NULL,
  student_id TEXT NOT NULL,
  -- JSON chiffré : EdGradeInfo sans `ref`
  data_enc   TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, ref)
);
