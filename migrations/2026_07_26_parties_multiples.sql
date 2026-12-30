-- Migration : parties multiples (nom optionnel + bibliothèque de parties)
-- Usage : mysql -u <user> -p amongus < migrations/2026_07_26_parties_multiples.sql

ALTER TABLE `jeu`
  ADD COLUMN `nom` varchar(100) DEFAULT NULL AFTER `id`;
