-- Migration : postes de réparation caméras (QR codes fixes IRL)
-- Usage :
--   mysql -u <user> -p amongus < migrations/2026_07_17_postes_reparation_cameras.sql

SET @db = DATABASE();

-- Table des postes physiques (QR imprimés, identiques d'une partie à l'autre)
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'postes_reparation_cameras') = 0,
  'CREATE TABLE `postes_reparation_cameras` (
    `id` int NOT NULL AUTO_INCREMENT,
    `token` varchar(64) NOT NULL,
    `label` varchar(100) NOT NULL,
    `actif` tinyint(1) NOT NULL DEFAULT ''1'',
    PRIMARY KEY (`id`),
    UNIQUE KEY `token` (`token`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci',
  'SELECT ''Table postes_reparation_cameras déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Poste actif pour la partie en cours (tiré au hasard à chaque brouillage manuel)
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'jeu' AND COLUMN_NAME = 'poste_reparation_cameras_actif') = 0,
  'ALTER TABLE `jeu` ADD COLUMN `poste_reparation_cameras_actif` int DEFAULT NULL AFTER `brouillage_cameras`',
  'SELECT ''Colonne poste_reparation_cameras_actif déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5 postes fixes (tokens stables pour QR imprimables)
INSERT IGNORE INTO `postes_reparation_cameras` (`id`, `token`, `label`, `actif`) VALUES
(1, 'cam-repair-001-a1b2c3d4-e5f6-4789-a012-345678901001', 'Poste 1', 1),
(2, 'cam-repair-002-b2c3d4e5-f6a7-4890-b123-456789012002', 'Poste 2', 1),
(3, 'cam-repair-003-c3d4e5f6-a7b8-4901-c234-567890123003', 'Poste 3', 1),
(4, 'cam-repair-004-d4e5f6a7-b8c9-4012-d345-678901234004', 'Poste 4', 1),
(5, 'cam-repair-005-e5f6a7b8-c9d0-4123-e456-789012345005', 'Poste 5', 1);
