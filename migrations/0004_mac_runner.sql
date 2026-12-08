-- Prüfung auf dem Mac: Wer führt einen Lauf aus? 'github' (Cloud) oder 'mac' (Chrome auf dem Mac der Nutzerin/des Nutzers)
ALTER TABLE runs ADD COLUMN runner TEXT NOT NULL DEFAULT 'github';
