-- Migration : Sabotages en quota d'équipe imposteurs (plus par joueur)
-- + cooldown entre sabotages au niveau partie
--
-- Usage :
--   mysql -u <user> -p amongus < migrations/2026_07_14_sabotage_equipe.sql

ALTER TABLE `jeu`
  ADD COLUMN `cooldown_sabotage_minutes` int NOT NULL DEFAULT 5 AFTER `cooldown_cameras_minutes`,
  ADD COLUMN `nb_sabotages_partie` int NOT NULL DEFAULT 0 AFTER `dernier_brouillage_cameras_at`,
  ADD COLUMN `nb_sabotages_depuis_conseil` int NOT NULL DEFAULT 0 AFTER `nb_sabotages_partie`,
  ADD COLUMN `dernier_sabotage_at` datetime DEFAULT NULL AFTER `nb_sabotages_depuis_conseil`;

-- Reprise des compteurs existants (somme des imposteurs par partie)
UPDATE `jeu` j
SET
  j.`nb_sabotages_partie` = COALESCE((
    SELECT SUM(p.`nb_sabotages_partie`)
    FROM `participation_jeu` p
    WHERE p.`id_jeu` = j.`id` AND p.`role` = 'imposteur'
  ), 0),
  j.`nb_sabotages_depuis_conseil` = COALESCE((
    SELECT SUM(p.`nb_sabotages_depuis_conseil`)
    FROM `participation_jeu` p
    WHERE p.`id_jeu` = j.`id` AND p.`role` = 'imposteur'
  ), 0);
