-- Migration : Limites Ingénieur + compteurs d'usage
--   mysql -u <user> -p amongus < migrations/2026_07_13_limites_ingenieur.sql

SET @db = DATABASE();

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'jeu' AND COLUMN_NAME = 'max_reparations_sabotage_ingenieur') = 0,
  'ALTER TABLE `jeu` ADD COLUMN `max_reparations_sabotage_ingenieur` int NOT NULL DEFAULT ''1'' AFTER `cooldown_cameras_minutes`',
  'SELECT ''Colonne max_reparations_sabotage_ingenieur déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'jeu' AND COLUMN_NAME = 'max_recharges_cameras_ingenieur') = 0,
  'ALTER TABLE `jeu` ADD COLUMN `max_recharges_cameras_ingenieur` int NOT NULL DEFAULT ''1'' AFTER `max_reparations_sabotage_ingenieur`',
  'SELECT ''Colonne max_recharges_cameras_ingenieur déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'participation_jeu' AND COLUMN_NAME = 'nb_reparations_sabotage_ingenieur') = 0,
  'ALTER TABLE `participation_jeu` ADD COLUMN `nb_reparations_sabotage_ingenieur` int NOT NULL DEFAULT ''0'' AFTER `sherif_tir_utilise`',
  'SELECT ''Colonne nb_reparations_sabotage_ingenieur déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'participation_jeu' AND COLUMN_NAME = 'nb_recharges_cameras_utilisees') = 0,
  'ALTER TABLE `participation_jeu` ADD COLUMN `nb_recharges_cameras_utilisees` int NOT NULL DEFAULT ''0'' AFTER `nb_reparations_sabotage_ingenieur`',
  'SELECT ''Colonne nb_recharges_cameras_utilisees déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

UPDATE `roles` SET `description` = 'Peut résoudre un nombre limité de Sabotages par partie. Dispose de recharges pour réparer les caméras (hors Sabotage — les caméras sont coupées automatiquement pendant un Sabotage).' WHERE `nom` = 'ingenieur';
