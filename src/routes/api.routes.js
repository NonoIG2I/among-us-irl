const { Router } = require('express');
const apiController = require('../controllers/api.controller');
const authController = require('../controllers/auth.controller');
const adminController = require('../controllers/admin.controller');
const missionController = require('../controllers/mission.controller');
const jeuController = require('../controllers/jeu.controller');
const playerController = require('../controllers/player.controller');
const journalController = require('../controllers/journal.controller');
const { requireApiAuth, requireApiAdmin } = require('../middlewares/auth.middleware');
const { uploadAvatar, uploadMission } = require('../middlewares/upload.middleware');

const router = Router();

router.get('/health', apiController.healthCheck);

router.post('/login', authController.login);
router.post('/logout', authController.logout);
router.get('/me', requireApiAuth, authController.me);

// État public du jeu (Conseil + Sabotage) — SANS authentification (page de connexion `views/index.html`)
router.get('/jeu/etat-public', jeuController.getEtatJeuPublic);

// CRUD joueurs — réservé à l'admin (onglet "Gestion des Joueurs")
router.get('/joueurs', requireApiAdmin, adminController.listPlayers);
router.post('/joueurs', requireApiAdmin, uploadAvatar.single('photo'), adminController.createPlayer);
router.put('/joueurs/:id', requireApiAdmin, uploadAvatar.single('photo'), adminController.updatePlayer);
router.delete('/joueurs/:id', requireApiAdmin, adminController.deletePlayer);

// CRUD missions (table `defis`) — réservé à l'admin (onglet "Gestion des Missions")
router.get('/missions', requireApiAdmin, missionController.listMissions);
router.post('/missions', requireApiAdmin, uploadMission.single('image'), missionController.createMission);
router.put('/missions/:id', requireApiAdmin, uploadMission.single('image'), missionController.updateMission);
router.delete('/missions/:id', requireApiAdmin, missionController.deleteMission);

// Lancement de partie (onglet "Lancer Partie") — réservé à l'admin
router.get('/roles', requireApiAdmin, jeuController.listRoles);
router.get('/parties', requireApiAdmin, jeuController.listParties);
router.get('/parties/en-attente', requireApiAdmin, jeuController.getPartieEnAttente);
router.get('/parties/:id', requireApiAdmin, jeuController.getPartieById);
router.post('/parties', requireApiAdmin, jeuController.createPartie);
router.put('/parties/:id/roles', requireApiAdmin, jeuController.updateRolesPartie);
router.delete('/parties/:id', requireApiAdmin, jeuController.deletePartie);

// Tableau de bord Live (onglet "Lancer Partie", partie `en_cours`) — réservé à l'admin
router.put('/jeu/:id/lancer', requireApiAdmin, jeuController.lancerPartie);
router.put('/jeu/:id/terminer', requireApiAdmin, jeuController.terminerPartie);
router.get('/jeu/en-cours', requireApiAdmin, jeuController.getPartieEnCours);
router.get('/jeu/:id/limites', requireApiAdmin, jeuController.getLimitesPartie);
router.put('/jeu/:id/limites', requireApiAdmin, jeuController.updateLimitesPartie);
router.post('/jeu/:id/limites/reset', requireApiAdmin, jeuController.resetLimitesPartie);
router.get('/jeu/journal', requireApiAdmin, journalController.getJournalPartieEnCours);
router.get('/jeu/:id/journal', requireApiAdmin, journalController.getJournalPartieById);
router.get('/jeu/:id_jeu/joueur/:id_joueur/missions', requireApiAdmin, jeuController.getMissionsJoueur);
router.put('/jeu/:id_jeu/joueur/:id_joueur/defi/:id_defi/valider', requireApiAdmin, jeuController.validerMissionManuellement);
router.put('/jeu/:id_jeu/joueur/:id_joueur/eliminer', requireApiAdmin, jeuController.eliminerJoueur);

// Conseil (Phases 1 & 2 & 3) + Fin de Partie manuelle — réservé à l'admin
router.put('/jeu/:id/conseil/appeler', requireApiAdmin, jeuController.appelerConseilAdmin);
router.put('/jeu/:id/conseil/audio-off', requireApiAdmin, jeuController.declencherAudioOffConseil);
// Conseil, Mode "vote" uniquement — ouverture/clôture du scrutin par l'admin
router.put('/jeu/:id/conseil/vote/ouvrir', requireApiAdmin, jeuController.ouvrirVoteConseil);
router.put('/jeu/:id/conseil/vote/cloturer', requireApiAdmin, jeuController.cloturerVoteConseil);
router.put('/jeu/:id_jeu/joueur/:id_joueur/ejecter', requireApiAdmin, jeuController.ejecterJoueur);
router.put('/jeu/:id/conseil/terminer', requireApiAdmin, jeuController.terminerConseil);
router.put('/jeu/:id/victoire-manuelle/imposteurs', requireApiAdmin, jeuController.victoireManuelleImposteurs);

// Sabotage — bouton Admin de la barre d'actions globales (Tableau de bord Live)
router.put('/jeu/:id/sabotage/toggle', requireApiAdmin, jeuController.basculerSabotage);

// Salle de Sécurité (Caméras WebRTC) — brouillage/réparation manuelle par l'Admin
router.put('/jeu/:id/cameras/toggle', requireApiAdmin, jeuController.basculerBrouillageCameras);

// Projecteur — vue dédiée (etat_affiche, jamais etat) : distincte de /jeu/en-cours
router.get('/projector/etat-actuel', requireApiAdmin, jeuController.getVueProjecteurActuelle);

// Interface Joueur (téléphone) — réservé à un joueur authentifié (via sa propre session)
router.get('/player/state', requireApiAuth, playerController.getState);
router.put('/player/mission/:id/submit', requireApiAuth, playerController.submitMission);
router.put('/player/kill/:id_cible', requireApiAuth, playerController.kill);
router.put('/player/signalement-mort/:id_acteur', requireApiAuth, playerController.signalementMort);
router.put('/player/sherif/kill/:id_cible', requireApiAuth, playerController.sherifKill);
router.put('/player/sabotage', requireApiAuth, playerController.sabotage);
router.put('/player/sabotage/resoudre', requireApiAuth, playerController.resoudreSabotageIngenieur);
router.put('/player/cameras/jam', requireApiAuth, playerController.brouillerCameras);
router.put('/player/cameras/reparer', requireApiAuth, playerController.reparerCamerasIngenieur);
router.put('/player/cameras/reparer/scan', requireApiAuth, playerController.reparerCamerasParScan);
router.put('/player/conseil', requireApiAuth, playerController.appelerConseil);
router.put('/player/vote', requireApiAuth, playerController.voter);
router.put('/player/notes', requireApiAuth, playerController.enregistrerNotes);
router.delete('/player/notes', requireApiAuth, playerController.supprimerNotes);
router.put('/player/password', requireApiAuth, playerController.changerMotDePasse);

module.exports = router;
