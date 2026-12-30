-- Migration : Journal de partie (Admin temps réel + Docteur après Conseil)
-- Usage : mysql -u <user> -p amongus < migrations/2026_07_13_journal_partie.sql

CREATE TABLE IF NOT EXISTS `journal_partie` (
  `id` int NOT NULL AUTO_INCREMENT,
  `id_jeu` int NOT NULL,
  `categorie` varchar(30) NOT NULL,
  `action` varchar(80) NOT NULL,
  `id_joueur` int DEFAULT NULL,
  `id_acteur` int DEFAULT NULL,
  `message` varchar(500) NOT NULL,
  `visible_docteur` tinyint(1) NOT NULL DEFAULT '0',
  `heure` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_journal_jeu_heure` (`id_jeu`, `heure`),
  KEY `idx_journal_docteur` (`id_jeu`, `visible_docteur`, `categorie`),
  KEY `id_joueur` (`id_joueur`),
  KEY `id_acteur` (`id_acteur`),
  CONSTRAINT `journal_partie_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  CONSTRAINT `journal_partie_ibfk_2` FOREIGN KEY (`id_joueur`) REFERENCES `joueurs` (`id`) ON DELETE SET NULL,
  CONSTRAINT `journal_partie_ibfk_3` FOREIGN KEY (`id_acteur`) REFERENCES `joueurs` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Description du rôle Docteur
UPDATE `roles`
SET `description` = 'Dans ses outils, consulte l''heure et l''identité des joueurs tués depuis le dernier Conseil — informations révélées uniquement une fois le Conseil terminé (pas en direct).'
WHERE `nom` = 'docteur';
