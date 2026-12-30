-- Migration : Temps indicatifs (Conseil, Sabotage) + limites Imposteur (kills, sabotages, caméras)
-- À exécuter une seule fois sur une base `amongus` déjà existante.
--
-- Usage :
--   mysql -u <user> -p amongus < migrations/2026_07_13_temps_et_limites.sql

-- Paramètres de partie (configurables à la création, modifiables en BDD à tout moment)
ALTER TABLE `jeu`
  ADD COLUMN `duree_conseil_minutes` int NOT NULL DEFAULT 5 AFTER `duree_minutes`,
  ADD COLUMN `duree_sabotage_minutes` int NOT NULL DEFAULT 5 AFTER `duree_conseil_minutes`,
  ADD COLUMN `max_sabotages_partie` int NOT NULL DEFAULT 3 AFTER `duree_sabotage_minutes`,
  ADD COLUMN `max_sabotages_entre_conseils` int NOT NULL DEFAULT 1 AFTER `max_sabotages_partie`,
  ADD COLUMN `max_kills_entre_conseils` int NOT NULL DEFAULT 2 AFTER `max_sabotages_entre_conseils`,
  ADD COLUMN `cooldown_kill_minutes` int NOT NULL DEFAULT 5 AFTER `max_kills_entre_conseils`,
  ADD COLUMN `cooldown_cameras_minutes` int NOT NULL DEFAULT 10 AFTER `cooldown_kill_minutes`;

-- Horodatages pour les décomptes indicatifs et le cooldown caméras (global)
ALTER TABLE `jeu`
  ADD COLUMN `conseil_debut_at` datetime DEFAULT NULL AFTER `cooldown_cameras_minutes`,
  ADD COLUMN `sabotage_debut_at` datetime DEFAULT NULL AFTER `conseil_debut_at`,
  ADD COLUMN `dernier_brouillage_cameras_at` datetime DEFAULT NULL AFTER `sabotage_debut_at`;

-- Compteurs par imposteur (réinitialisés à la fin de chaque Conseil)
ALTER TABLE `participation_jeu`
  ADD COLUMN `nb_sabotages_partie` int NOT NULL DEFAULT 0 AFTER `etat_affiche`,
  ADD COLUMN `nb_sabotages_depuis_conseil` int NOT NULL DEFAULT 0 AFTER `nb_sabotages_partie`,
  ADD COLUMN `nb_kills_depuis_conseil` int NOT NULL DEFAULT 0 AFTER `nb_sabotages_depuis_conseil`,
  ADD COLUMN `dernier_kill_at` datetime DEFAULT NULL AFTER `nb_kills_depuis_conseil`;
