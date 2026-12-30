-- Migration : Notes privées par joueur et par partie
--   mysql -u <user> -p amongus < migrations/2026_07_13_notes_joueur.sql

SET @db = DATABASE();

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'participation_jeu' AND COLUMN_NAME = 'notes') = 0,
  'ALTER TABLE `participation_jeu` ADD COLUMN `notes` TEXT DEFAULT NULL AFTER `nb_recharges_cameras_utilisees`',
  'SELECT ''Colonne notes déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
