-- Migration : Brouillage caméras individualisé par imposteur (quota + cooldown perso)
--
-- Usage :
--   mysql -u <user> -p amongus < migrations/2026_07_14_brouillage_cameras_imposteur.sql

ALTER TABLE `jeu`
  ADD COLUMN `max_brouillages_cameras_partie` int NOT NULL DEFAULT 2 AFTER `cooldown_sabotage_minutes`,
  ADD COLUMN `max_brouillages_cameras_entre_conseils` int NOT NULL DEFAULT 1 AFTER `max_brouillages_cameras_partie`;

ALTER TABLE `participation_jeu`
  ADD COLUMN `nb_brouillages_cameras_partie` int NOT NULL DEFAULT 0 AFTER `dernier_kill_at`,
  ADD COLUMN `nb_brouillages_cameras_depuis_conseil` int NOT NULL DEFAULT 0 AFTER `nb_brouillages_cameras_partie`,
  ADD COLUMN `dernier_brouillage_cameras_at` datetime DEFAULT NULL AFTER `nb_brouillages_cameras_depuis_conseil`;
