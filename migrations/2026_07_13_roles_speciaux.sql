-- Migration : Nouveaux rôles spéciaux (Sherif, Amoureux, Maire, Tapageur, Ingénieur, Docteur)
-- Idempotente : peut être relancée sans erreur si déjà appliquée.
--   mysql -u <user> -p amongus < migrations/2026_07_13_roles_speciaux.sql

-- Colonnes supplémentaires sur participation_jeu (ajout conditionnel)
SET @db = DATABASE();

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'participation_jeu' AND COLUMN_NAME = 'id_partenaire_amoureux') = 0,
  'ALTER TABLE `participation_jeu` ADD COLUMN `id_partenaire_amoureux` int DEFAULT NULL AFTER `dernier_kill_at`',
  'SELECT ''Colonne id_partenaire_amoureux déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'participation_jeu' AND COLUMN_NAME = 'sherif_tir_utilise') = 0,
  'ALTER TABLE `participation_jeu` ADD COLUMN `sherif_tir_utilise` tinyint(1) NOT NULL DEFAULT ''0'' AFTER `id_partenaire_amoureux`',
  'SELECT ''Colonne sherif_tir_utilise déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
   WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'participation_jeu' AND CONSTRAINT_NAME = 'participation_jeu_ibfk_partenaire') = 0,
  'ALTER TABLE `participation_jeu` ADD CONSTRAINT `participation_jeu_ibfk_partenaire` FOREIGN KEY (`id_partenaire_amoureux`) REFERENCES `joueurs` (`id`) ON DELETE SET NULL',
  'SELECT ''Contrainte participation_jeu_ibfk_partenaire déjà présente'' AS info'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Catalogue des rôles : remplace detective / ange_gardien s'ils existent encore
DELETE FROM `selection_roles_partie` WHERE `id_role` IN (
  SELECT `id` FROM `roles` WHERE `nom` IN ('detective', 'ange_gardien')
);
DELETE FROM `roles` WHERE `nom` IN ('detective', 'ange_gardien');

INSERT INTO `roles` (`id`, `nom`, `description`) VALUES
(4, 'sherif', 'Pendant la partie, peut éliminer un joueur : s''il cible un Imposteur il survit, sinon il meurt lui-même. Un seul tir par partie.'),
(5, 'amoureux', 'Doit rester en vie à deux : si l''un meurt, l''autre meurt aussi.'),
(6, 'maire', 'Son vote compte double lors des Conseils en mode Vote.'),
(7, 'tapageur', 'À sa mort, une notification est envoyée à tous les joueurs.'),
(8, 'ingenieur', 'Peut résoudre un nombre limité de Sabotages par partie. Dispose de recharges pour réparer les caméras (hors Sabotage — les caméras sont coupées automatiquement pendant un Sabotage).'),
(9, 'docteur', 'Dans ses outils, consulte l''heure et l''identité des joueurs tués depuis le dernier Conseil — informations révélées uniquement une fois le Conseil terminé (pas en direct).')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);

ALTER TABLE `roles` AUTO_INCREMENT = 10;
