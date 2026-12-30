-- Migration : Système de vote au Conseil (nouveau mode "vote" au lancement de partie)
-- À exécuter une seule fois sur une base `amongus` déjà existante (le fichier
-- `amongus.sql` a été mis à jour pour les nouvelles installations complètes).
--
-- Usage :
--   mysql -u <user> -p amongus < migrations/2026_07_13_vote_conseil.sql

-- `jeu.mode_vote` : choisi à la CRÉATION de la partie, ne change jamais en cours de
-- route. 'manuel' = comportement historique (l'animateur éjecte lui-même pendant le
-- Conseil, cf. `ejecterJoueur`). 'vote' = les joueurs vivants votent sur leur
-- téléphone, l'animateur clôture le scrutin quand il le souhaite (asynchrone).
ALTER TABLE `jeu`
  ADD COLUMN `mode_vote` enum('manuel','vote') NOT NULL DEFAULT 'manuel' AFTER `mode_jeu`;

-- `jeu.conseil_numero` : incrémenté à chaque appel de Conseil (joueur ou admin). Sert
-- à isoler les votes d'une session de Conseil de ceux d'un Conseil précédent dans la
-- même partie (plusieurs Conseils sont possibles au cours d'une même partie).
ALTER TABLE `jeu`
  ADD COLUMN `conseil_numero` int NOT NULL DEFAULT '0' AFTER `phase_conseil`;

-- `jeu.phase_conseil` : nouvelles valeurs 'vote' (scrutin ouvert, mode vote uniquement)
-- et 'resultat' (scrutin clôturé, révélation en cours sur le Projecteur, avant que
-- l'admin ne clique "Fin de Conseil"). Les parties en mode 'manuel' ne passeront
-- jamais par ces deux valeurs.
ALTER TABLE `jeu`
  MODIFY COLUMN `phase_conseil` enum('appel','revele','vote','resultat') DEFAULT NULL;

-- `votes_conseil` : un vote par joueur vivant et par session de Conseil (`conseil_numero`).
-- `id_cible` NULL = vote blanc ("Passer"). La contrainte UNIQUE permet de changer
-- d'avis (UPSERT) jusqu'à la clôture du scrutin par l'admin.
CREATE TABLE `votes_conseil` (
  `id` int NOT NULL AUTO_INCREMENT,
  `id_jeu` int NOT NULL,
  `conseil_numero` int NOT NULL,
  `id_votant` int NOT NULL,
  `id_cible` int DEFAULT NULL,
  `horodatage` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_vote_par_conseil` (`id_jeu`,`conseil_numero`,`id_votant`),
  KEY `id_votant` (`id_votant`),
  KEY `id_cible` (`id_cible`),
  CONSTRAINT `votes_conseil_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  CONSTRAINT `votes_conseil_ibfk_2` FOREIGN KEY (`id_votant`) REFERENCES `joueurs` (`id`) ON DELETE CASCADE,
  CONSTRAINT `votes_conseil_ibfk_3` FOREIGN KEY (`id_cible`) REFERENCES `joueurs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
