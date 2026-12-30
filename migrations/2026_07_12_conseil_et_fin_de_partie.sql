-- Migration : Conseil (Phases 1/2/3), Rôle Médecin, Conditions de Fin de Partie
-- À exécuter une seule fois sur une base `amongus` déjà existante (le fichier
-- `amongus.sql` a été mis à jour pour les nouvelles installations complètes).
--
-- Usage :
--   mysql -u <user> -p amongus < migrations/2026_07_12_conseil_et_fin_de_partie.sql

-- `jeu.phase_conseil` : sous-état du Conseil (NULL hors conseil) :
--   'appel'  → Phase 1, audio en boucle, écrans en attente.
--   'revele' → Phase 2, audio coupé, grille des morts affichée sur le Projecteur.
ALTER TABLE `jeu`
  ADD COLUMN `phase_conseil` enum('appel','revele') DEFAULT NULL AFTER `en_conseil`;

-- `jeu.resultat` : renseigné uniquement quand `statut = 'termine'`.
ALTER TABLE `jeu`
  ADD COLUMN `resultat` enum('crewmates','imposteurs') DEFAULT NULL;

-- `participation_jeu.etat_affiche` : état "public" utilisé UNIQUEMENT par le Projecteur.
-- Reste à 'en vie' pendant toute la phase de jeu (même si `etat` est déjà 'mort' en BDD),
-- et n'est synchronisé sur `etat` qu'au moment de la Phase 2 du Conseil (Éteindre l'audio)
-- ou immédiatement lors d'une Éjection (déjà visible via l'animation plein écran).
ALTER TABLE `participation_jeu`
  ADD COLUMN `etat_affiche` enum('en vie','mort') NOT NULL DEFAULT 'en vie';

-- Aligne l'état affiché sur l'état réel pour les parties déjà existantes (évite
-- d'afficher "en vie" à tort sur le Projecteur pour des morts déjà connues).
UPDATE `participation_jeu` SET `etat_affiche` = `etat`;
