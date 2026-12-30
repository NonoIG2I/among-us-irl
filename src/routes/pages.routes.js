const { Router } = require('express');
const pagesController = require('../controllers/pages.controller');
const noCache = require('../middlewares/noCache.middleware');
const {
  redirectIfAuthenticated,
  requirePlayer,
  requireAdmin,
} = require('../middlewares/auth.middleware');

const router = Router();

// Toutes les pages HTML sont servies sans cache
router.use(noCache);

router.get('/', redirectIfAuthenticated, pagesController.home);
router.get('/joueur', requirePlayer, pagesController.player);
router.get('/admin', requireAdmin, pagesController.admin);
router.get('/admin/journal', requireAdmin, pagesController.journal);
router.get('/admin/journal/:id', requireAdmin, pagesController.journalArchive);
// Surveillance caméras admin — même flux WebRTC, sans masques Conseil/Sabotage/Brouillage.
router.get('/admin/cameras', requireAdmin, pagesController.adminCameras);
router.get('/admin/postes-reparation', requireAdmin, pagesController.adminPostesReparation);
router.get('/projecteur', requireAdmin, pagesController.projector);
// Salle de Sécurité (Caméras WebRTC) — poste fixe dédié, en accès libre (pas de compte
// requis). Volontairement SANS `requireAdmin` : ce poste ne doit jamais porter de session
// Admin (sinon quiconque y a accès pourrait ensuite ouvrir /admin en changeant juste l'URL).
// La page reste purement passive/lecture (caméras + écrans Conseil/Sabotage/Victoire), donc
// aucune action sensible n'est exposée en la laissant publique sur le réseau local.
router.get('/securite', pagesController.securite);
// QR code + URL amongus.local — afficher sur le projecteur avant la partie.
router.get('/acces', pagesController.acces);
// Scan QR réparation caméras — redirige vers login si pas de session, puis retour auto.
router.get('/reparation/camera/:token', pagesController.scanReparationCamera);

module.exports = router;
