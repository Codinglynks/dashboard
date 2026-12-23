-- Objectifs de moyenne : note (sur 20) au-dessus de laquelle un objectif est réparti sur plusieurs contrôles.
ALTER TABLE users ADD COLUMN goal_max_grade REAL NOT NULL DEFAULT 18;
