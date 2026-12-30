-- Migration : ajout du résultat de victoire « amoureux »
-- À exécuter une seule fois sur une base `amongus` déjà existante.
--
-- Usage :
--   mysql -u <user> -p amongus < migrations/2026_07_14_victoire_amoureux.sql

ALTER TABLE `jeu`
  MODIFY COLUMN `resultat` enum('crewmates','imposteurs','amoureux') DEFAULT NULL;
