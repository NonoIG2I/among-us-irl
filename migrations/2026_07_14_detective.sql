-- Migration : renommage Docteur → Détective + colonnes journal pour dossiers par Conseil
-- Usage : mysql -u <user> -p amongus < migrations/2026_07_14_detective.sql

UPDATE `roles`
SET
  `nom` = 'detective',
  `description` = 'Après chaque Conseil, consulte le dossier d''enquête : morts survenues depuis le Conseil précédent (cause uniquement, jamais le nom du tueur), sabotages, Conseils et détail des votes. Historique complet disponible.'
WHERE `nom` = 'docteur';

UPDATE `roles`
SET `description` = 'Voit en direct qui est en vie ou mort. Reçoit une alerte à chaque élimination. Indisponible pendant un Conseil ou un Sabotage.'
WHERE `nom` = 'medecin';

UPDATE `participation_jeu` SET `role` = 'detective' WHERE `role` = 'docteur';

ALTER TABLE `journal_partie`
  CHANGE COLUMN `visible_docteur` `visible_detective` tinyint(1) NOT NULL DEFAULT '0';

ALTER TABLE `journal_partie`
  ADD COLUMN `conseil_numero` int DEFAULT NULL AFTER `visible_detective`,
  ADD KEY `idx_journal_detective_conseil` (`id_jeu`, `conseil_numero`, `categorie`);
