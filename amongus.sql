-- phpMyAdmin SQL Dump
-- version 5.2.1deb3
-- https://www.phpmyadmin.net/
--

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `amongus`
--

-- --------------------------------------------------------

--
-- Table structure for table `defis`
--

CREATE TABLE `defis` (
  `id` int NOT NULL,
  `titre` varchar(255) NOT NULL,
  `type_mission` varchar(50) NOT NULL,
  `donnees` json NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `defis`
--

INSERT INTO `defis` (`id`, `titre`, `type_mission`, `donnees`) VALUES
(33, 'MISSION 1', 'question_reponse', '{\"consigne\": \"Noter la case ou se situe le panda lettre + numéro \\r\\nen MAJUSCULE sans espace \\r\\nExemple : A1\", \"image_globale\": null, \"reponse_attendue\": \"D5\"}'),
(34, 'MISSION 2', 'multi_reponses', '{\"consigne\": \"Entrer les numéros des 3 dés dans l\'ordre croissant (du plus petit au plus grand)\", \"elements\": [{\"label\": \"Dé 1 (le plus petit numéro)\", \"image_specifique\": null, \"reponse_attendue\": \"1\"}, {\"label\": \"Dé 2\", \"image_specifique\": null, \"reponse_attendue\": \"3\"}, {\"label\": \"Dé 3 (le plus grand numéro)\", \"image_specifique\": null, \"reponse_attendue\": \"4\"}], \"image_globale\": null}'),
(35, 'Mission 3', 'question_reponse', '{\"consigne\": \"Répondre au rébus en donnant la réponse en MAJUSCULE et sans accents\\r\\nExemple si la réponse est dembélé ecrire : DEMBELE\", \"image_globale\": null, \"reponse_attendue\": \"NENUPHARE\"}'),
(36, 'MISSION 4', 'validation_admin', '{\"consigne\": \"Prendre une feuille la colorier et la faire valider au maitre du jeu\", \"image_globale\": null}'),
(37, 'MISSION 5', 'question_reponse', '{\"consigne\": \"De quelle couleur est la boule ?\\r\\nécrire la réponse en MAJUSCULE \\r\\nExemple bleu => BLEU\", \"image_globale\": null, \"reponse_attendue\": \"NOIR\"}'),
(38, 'MISSION 6', 'question_reponse', '{\"consigne\": \"Quel est le numéro du verre qui sera rempli en premier ?\\r\\nEcrire le numéro\", \"image_globale\": null, \"reponse_attendue\": \"6\"}'),
(39, 'MISSION 8', 'multi_reponses', '{\"consigne\": \"Répondre à chaque rébus dans l\'ordre \\r\\nRéponse en MAJUSCULE sans accents \\r\\nExemple Dembélé => DEMBELE\", \"elements\": [{\"label\": \"Rébus 1\", \"image_specifique\": null, \"reponse_attendue\": \"COCCINELLE\"}, {\"label\": \"Rébus 2\", \"image_specifique\": null, \"reponse_attendue\": \"PARAPLUIE\"}, {\"label\": \"Rébus 3\", \"image_specifique\": null, \"reponse_attendue\": \"NOIX DE COCO\"}], \"image_globale\": null}'),
(40, 'MISSION 11', 'question_reponse', '{\"consigne\": \"Ecrire la lettre en MAJUSCULE\", \"image_globale\": null, \"reponse_attendue\": \"A\"}');

-- --------------------------------------------------------

--
-- Table structure for table `historique_jeu`
--

CREATE TABLE `historique_jeu` (
  `id` int NOT NULL,
  `id_jeu` int NOT NULL,
  `id_joueur` int DEFAULT NULL,
  `action` varchar(255) NOT NULL,
  `heure` datetime DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- --------------------------------------------------------

--
-- Table structure for table `jeu`
--

CREATE TABLE `jeu` (
  `id` int NOT NULL,
  `nom` varchar(100) DEFAULT NULL,
  `date_partie` datetime DEFAULT CURRENT_TIMESTAMP,
  `duree_minutes` int DEFAULT NULL,
  `duree_conseil_minutes` int NOT NULL DEFAULT '5',
  `duree_sabotage_minutes` int NOT NULL DEFAULT '5',
  `max_sabotages_partie` int NOT NULL DEFAULT '3',
  `max_sabotages_entre_conseils` int NOT NULL DEFAULT '1',
  `max_kills_entre_conseils` int NOT NULL DEFAULT '2',
  `cooldown_kill_minutes` int NOT NULL DEFAULT '5',
  `cooldown_cameras_minutes` int NOT NULL DEFAULT '10',
  `cooldown_sabotage_minutes` int NOT NULL DEFAULT '5',
  `max_brouillages_cameras_partie` int NOT NULL DEFAULT '2',
  `max_brouillages_cameras_entre_conseils` int NOT NULL DEFAULT '1',
  `max_reparations_sabotage_ingenieur` int NOT NULL DEFAULT '1',
  `max_recharges_cameras_ingenieur` int NOT NULL DEFAULT '1',
  `conseil_debut_at` datetime DEFAULT NULL,
  `sabotage_debut_at` datetime DEFAULT NULL,
  `dernier_brouillage_cameras_at` datetime DEFAULT NULL,
  `nb_sabotages_partie` int NOT NULL DEFAULT '0',
  `nb_sabotages_depuis_conseil` int NOT NULL DEFAULT '0',
  `dernier_sabotage_at` datetime DEFAULT NULL,
  `nb_saboteurs` int DEFAULT '1',
  `statut` enum('attente','en_cours','termine') NOT NULL DEFAULT 'attente',
  `nb_missions_par_joueur` int NOT NULL DEFAULT '5',
  `afficher_scores_conseil` tinyint(1) NOT NULL DEFAULT '0',
  `en_conseil` tinyint(1) NOT NULL DEFAULT '0',
  `phase_conseil` enum('appel','revele','vote','resultat') DEFAULT NULL,
  `conseil_numero` int NOT NULL DEFAULT '0',
  `sabotage_actif` tinyint(1) NOT NULL DEFAULT '0',
  `brouillage_cameras` tinyint(1) NOT NULL DEFAULT '0',
  `poste_reparation_cameras_actif` int DEFAULT NULL,
  `mode_jeu` enum('telephone','borne') NOT NULL DEFAULT 'borne',
  `mode_vote` enum('manuel','vote') NOT NULL DEFAULT 'manuel',
  `resultat` enum('crewmates','imposteurs','amoureux') DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `jeu`
--


-- --------------------------------------------------------

--
-- Table structure for table `joueurs`
--

CREATE TABLE `joueurs` (
  `id` int NOT NULL,
  `nom` varchar(50) NOT NULL,
  `mdp` varchar(255) NOT NULL,
  `photo` varchar(255) DEFAULT 'default_avatar.png',
  `Admin` tinyint(1) NOT NULL DEFAULT '0'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `joueurs`
--

INSERT INTO `joueurs` (`id`, `nom`, `mdp`, `photo`, `Admin`) VALUES
(1, 'Admin', 'admin1234', 'default_avatar.png', 1),
(2, 'Joueur1', 'demo1234', 'default_avatar.png', 0),
(3, 'Joueur2', 'demo1234', 'default_avatar.png', 0),
(4, 'Joueur3', 'demo1234', 'default_avatar.png', 0),
(5, 'Joueur4', 'demo1234', 'default_avatar.png', 0);

-- --------------------------------------------------------

--
-- Table structure for table `participation_jeu`
--

CREATE TABLE `participation_jeu` (
  `id_jeu` int NOT NULL,
  `id_joueur` int NOT NULL,
  `role` varchar(50) DEFAULT 'crewmate',
  `etat` enum('en vie','mort') DEFAULT 'en vie',
  `etat_affiche` enum('en vie','mort') NOT NULL DEFAULT 'en vie',
  `nb_sabotages_partie` int NOT NULL DEFAULT '0',
  `nb_sabotages_depuis_conseil` int NOT NULL DEFAULT '0',
  `nb_kills_depuis_conseil` int NOT NULL DEFAULT '0',
  `dernier_kill_at` datetime DEFAULT NULL,
  `nb_brouillages_cameras_partie` int NOT NULL DEFAULT '0',
  `nb_brouillages_cameras_depuis_conseil` int NOT NULL DEFAULT '0',
  `dernier_brouillage_cameras_at` datetime DEFAULT NULL,
  `id_partenaire_amoureux` int DEFAULT NULL,
  `sherif_tir_utilise` tinyint(1) NOT NULL DEFAULT '0',
  `nb_reparations_sabotage_ingenieur` int NOT NULL DEFAULT '0',
  `nb_recharges_cameras_utilisees` int NOT NULL DEFAULT '0',
  `notes` text
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `participation_jeu`
--


-- --------------------------------------------------------

--
-- Table structure for table `roles`
--

CREATE TABLE `roles` (
  `id` int NOT NULL,
  `nom` varchar(50) NOT NULL,
  `description` text
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `roles`
--

INSERT INTO `roles` (`id`, `nom`, `description`) VALUES
(1, 'imposteur', 'Doit éliminer les crewmates et saboter.'),
(2, 'crewmate', 'Doit accomplir ses missions pour gagner.'),
(3, 'medecin', 'Voit en direct qui est en vie ou mort. Reçoit une alerte à chaque élimination. Indisponible pendant un Conseil ou un Sabotage.'),
(4, 'sherif', 'Pendant la partie, peut éliminer un joueur : s''il cible un Imposteur il survit, sinon il meurt lui-même. Un seul tir par partie.'),
(5, 'amoureux', 'Doit rester en vie à deux : si l''un meurt, l''autre meurt aussi.'),
(6, 'maire', 'Son vote compte double lors des Conseils en mode Vote.'),
(7, 'tapageur', 'À sa mort, une notification est envoyée à tous les joueurs.'),
(8, 'ingenieur', 'Peut résoudre un nombre limité de Sabotages par partie. Dispose de recharges pour réparer les caméras (hors Sabotage — les caméras sont coupées automatiquement pendant un Sabotage).'),
(9, 'detective', 'Après chaque Conseil, consulte le dossier d''enquête : morts survenues depuis le Conseil précédent (cause uniquement, jamais le nom du tueur), sabotages, Conseils et détail des votes. Historique complet disponible.');

-- --------------------------------------------------------

--
-- Table structure for table `selection_defis_partie`
--

CREATE TABLE `selection_defis_partie` (
  `id_jeu` int NOT NULL,
  `id_defi` int NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `selection_defis_partie`
--


-- --------------------------------------------------------

--
-- Table structure for table `selection_roles_partie`
--

CREATE TABLE `selection_roles_partie` (
  `id_jeu` int NOT NULL,
  `id_role` int NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `selection_roles_partie`
--


-- --------------------------------------------------------

--
-- Table structure for table `suivi_missions`
--

CREATE TABLE `suivi_missions` (
  `id_jeu` int NOT NULL,
  `id_joueur` int NOT NULL,
  `id_defi` int NOT NULL,
  `est_reussie` tinyint(1) DEFAULT '0',
  `date_validation` timestamp NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `suivi_missions`
--


-- --------------------------------------------------------

--
-- Table structure for table `postes_reparation_cameras`
--

CREATE TABLE `postes_reparation_cameras` (
  `id` int NOT NULL,
  `token` varchar(64) NOT NULL,
  `label` varchar(100) NOT NULL,
  `actif` tinyint(1) NOT NULL DEFAULT '1'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Dumping data for table `postes_reparation_cameras`
--

INSERT INTO `postes_reparation_cameras` (`id`, `token`, `label`, `actif`) VALUES
(1, 'cam-repair-001-a1b2c3d4-e5f6-4789-a012-345678901001', 'Poste 1', 1),
(2, 'cam-repair-002-b2c3d4e5-f6a7-4890-b123-456789012002', 'Poste 2', 1),
(3, 'cam-repair-003-c3d4e5f6-a7b8-4901-c234-567890123003', 'Poste 3', 1),
(4, 'cam-repair-004-d4e5f6a7-b8c9-4012-d345-678901234004', 'Poste 4', 1),
(5, 'cam-repair-005-e5f6a7b8-c9d0-4123-e456-789012345005', 'Poste 5', 1);

-- --------------------------------------------------------

--
-- Table structure for table `votes_conseil`
--

CREATE TABLE `votes_conseil` (
  `id` int NOT NULL,
  `id_jeu` int NOT NULL,
  `conseil_numero` int NOT NULL,
  `id_votant` int NOT NULL,
  `id_cible` int DEFAULT NULL,
  `horodatage` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

--
-- Indexes for dumped tables
--

--
-- Indexes for table `defis`
--
ALTER TABLE `defis`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `historique_jeu`
--
ALTER TABLE `historique_jeu`
  ADD PRIMARY KEY (`id`),
  ADD KEY `id_jeu` (`id_jeu`),
  ADD KEY `id_joueur` (`id_joueur`);

--
-- Indexes for table `jeu`
--
ALTER TABLE `jeu`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `joueurs`
--
ALTER TABLE `joueurs`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `participation_jeu`
--
ALTER TABLE `participation_jeu`
  ADD PRIMARY KEY (`id_jeu`,`id_joueur`),
  ADD KEY `id_joueur` (`id_joueur`);

--
-- Indexes for table `roles`
--
ALTER TABLE `roles`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `selection_defis_partie`
--
ALTER TABLE `selection_defis_partie`
  ADD PRIMARY KEY (`id_jeu`,`id_defi`),
  ADD KEY `id_defi` (`id_defi`);

--
-- Indexes for table `selection_roles_partie`
--
ALTER TABLE `selection_roles_partie`
  ADD PRIMARY KEY (`id_jeu`,`id_role`),
  ADD KEY `id_role` (`id_role`);

--
-- Indexes for table `suivi_missions`
--
ALTER TABLE `suivi_missions`
  ADD PRIMARY KEY (`id_jeu`,`id_joueur`,`id_defi`),
  ADD KEY `id_joueur` (`id_joueur`),
  ADD KEY `id_defi` (`id_defi`);

--
-- Indexes for table `postes_reparation_cameras`
--
ALTER TABLE `postes_reparation_cameras`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `token` (`token`);

--
-- Indexes for table `votes_conseil`
--
ALTER TABLE `votes_conseil`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uniq_vote_par_conseil` (`id_jeu`,`conseil_numero`,`id_votant`),
  ADD KEY `id_votant` (`id_votant`),
  ADD KEY `id_cible` (`id_cible`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `defis`
--
ALTER TABLE `defis`
  MODIFY `id` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=41;

--
-- AUTO_INCREMENT for table `historique_jeu`
--
ALTER TABLE `historique_jeu`
  MODIFY `id` int NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `jeu`
--
ALTER TABLE `jeu`
  MODIFY `id` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=1;

--
-- AUTO_INCREMENT for table `joueurs`
--
ALTER TABLE `joueurs`
  MODIFY `id` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- AUTO_INCREMENT for table `roles`
--
ALTER TABLE `roles`
  MODIFY `id` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=10;

--
-- AUTO_INCREMENT for table `postes_reparation_cameras`
--
ALTER TABLE `postes_reparation_cameras`
  MODIFY `id` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- AUTO_INCREMENT for table `votes_conseil`
--
ALTER TABLE `votes_conseil`
  MODIFY `id` int NOT NULL AUTO_INCREMENT;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `historique_jeu`
--
ALTER TABLE `historique_jeu`
  ADD CONSTRAINT `historique_jeu_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `historique_jeu_ibfk_2` FOREIGN KEY (`id_joueur`) REFERENCES `joueurs` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `participation_jeu`
--
ALTER TABLE `participation_jeu`
  ADD CONSTRAINT `participation_jeu_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `participation_jeu_ibfk_2` FOREIGN KEY (`id_joueur`) REFERENCES `joueurs` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `participation_jeu_ibfk_partenaire` FOREIGN KEY (`id_partenaire_amoureux`) REFERENCES `joueurs` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `selection_defis_partie`
--
ALTER TABLE `selection_defis_partie`
  ADD CONSTRAINT `selection_defis_partie_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `selection_defis_partie_ibfk_2` FOREIGN KEY (`id_defi`) REFERENCES `defis` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `selection_roles_partie`
--
ALTER TABLE `selection_roles_partie`
  ADD CONSTRAINT `selection_roles_partie_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `selection_roles_partie_ibfk_2` FOREIGN KEY (`id_role`) REFERENCES `roles` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `suivi_missions`
--
ALTER TABLE `suivi_missions`
  ADD CONSTRAINT `suivi_missions_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `suivi_missions_ibfk_2` FOREIGN KEY (`id_joueur`) REFERENCES `joueurs` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `suivi_missions_ibfk_3` FOREIGN KEY (`id_defi`) REFERENCES `defis` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `votes_conseil`
--
ALTER TABLE `votes_conseil`
  ADD CONSTRAINT `votes_conseil_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `votes_conseil_ibfk_2` FOREIGN KEY (`id_votant`) REFERENCES `joueurs` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `votes_conseil_ibfk_3` FOREIGN KEY (`id_cible`) REFERENCES `joueurs` (`id`) ON DELETE CASCADE;

-- --------------------------------------------------------

--
-- Table structure for table `journal_partie`
--

CREATE TABLE `journal_partie` (
  `id` int NOT NULL AUTO_INCREMENT,
  `id_jeu` int NOT NULL,
  `categorie` varchar(30) NOT NULL,
  `action` varchar(80) NOT NULL,
  `id_joueur` int DEFAULT NULL,
  `id_acteur` int DEFAULT NULL,
  `message` varchar(500) NOT NULL,
  `visible_detective` tinyint(1) NOT NULL DEFAULT '0',
  `conseil_numero` int DEFAULT NULL,
  `heure` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_journal_jeu_heure` (`id_jeu`,`heure`),
  KEY `idx_journal_docteur` (`id_jeu`,`visible_detective`,`categorie`),
  KEY `idx_journal_detective_conseil` (`id_jeu`,`conseil_numero`,`categorie`),
  KEY `id_joueur` (`id_joueur`),
  KEY `id_acteur` (`id_acteur`),
  CONSTRAINT `journal_partie_ibfk_1` FOREIGN KEY (`id_jeu`) REFERENCES `jeu` (`id`) ON DELETE CASCADE,
  CONSTRAINT `journal_partie_ibfk_2` FOREIGN KEY (`id_joueur`) REFERENCES `joueurs` (`id`) ON DELETE SET NULL,
  CONSTRAINT `journal_partie_ibfk_3` FOREIGN KEY (`id_acteur`) REFERENCES `joueurs` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
