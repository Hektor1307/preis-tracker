-- Anzahl der Produkte eines Laufs, für die mindestens ein Shop mit echtem, bestätigtem Preis gefunden wurde.
ALTER TABLE runs ADD COLUMN products_priced INTEGER NOT NULL DEFAULT 0;
