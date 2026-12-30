-- Migration : Salle de Sécurité (Caméras WebRTC) + Brouillage des communications
-- À exécuter une seule fois sur une base `amongus` déjà existante (le fichier
-- `amongus.sql` a été mis à jour pour les nouvelles installations complètes).
--
-- Usage :
--   mysql -u <user> -p amongus < migrations/2026_07_12_salle_securite_cameras.sql

-- `jeu.brouillage_cameras` : Sabotage dédié à la Salle de Sécurité — indépendant du
-- Sabotage classique (`sabotage_actif`). Déclenché par un Imposteur (bouton "📡
-- Brouiller les Caméras") ou basculé manuellement par l'Admin. Émet `camera:jammed`
-- (1) / `camera:fixed` (0) globalement — écouté UNIQUEMENT par `views/security`.
ALTER TABLE `jeu`
  ADD COLUMN `brouillage_cameras` tinyint(1) NOT NULL DEFAULT '0' AFTER `sabotage_actif`;
