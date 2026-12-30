const socket = io({
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionDelayMax: 5000,
});

const DEFAULT_AVATAR_URL = '/img/avatars/default_avatar.png';
const DUREE_FLASH_KILL_MS = 2200;
const DUREE_ECRAN_VICTOIRE_MS = 12000;
/** Délai avant resync après reprise (debounce + jitter aléatoire anti-pic MySQL). */
const RESYNC_DEBOUNCE_MS = 800;
const RESYNC_JITTER_MS = 1500;

/* ============================================
   État local
   ============================================ */
let moi = null; // { id, nom, photo, Admin }
let jeuActuel = null; // { id, sabotage_actif, en_conseil, phase_conseil } ou null si pas de partie
let monRole = null;
let monRoleDescription = '';
let mesCapacitesDisponibles = false;
let sherifTirUtilise = false;
let monPartenaireAmoureux = null;
let mesCiblesSherif = [];
let mesCiblesSignalement = [];
let monEtat = null;
let mesMissions = [];
let mesAllies = [];
let mesCibles = [];
let joueursMedecin = []; // Uniquement rempli si monRole === 'medecin' (Monitoring)
let dossierDetective = null; // Uniquement rempli si monRole === 'detective'
let ciblesVote = []; // Mode "vote" : joueurs vivants votables
let monVote = undefined; // undefined = pas encore voté, null = Passer, number = id cible
let voteEnCours = false;
let mesLimites = null;
let mesLimitesIngenieur = null;
let limitesRecuesAt = 0;
let mesNotes = '';
let notesEnEdition = false;
let intervalLimites = null;
let stopDecompteSabotageJoueur = null;
let deconnexionBorneFixeEnCours = false; // Empêche chargerState() d'écraser l'écran de déconnexion forcée
let finPartieAffichee = false; // Empêche chargerState() d'écraser l'écran de victoire/défaite
let chargementInitialJoueurComplete = false;
let resyncEtatTimer = null;

/* ============================================
   Références DOM
   ============================================ */
const errorScreen = document.getElementById('player-error-screen');
const councilScreen = document.getElementById('player-council-screen');
const voteScreen = document.getElementById('player-vote-screen');
const voteGrid = document.getElementById('player-vote-grid');
const btnVoteSkip = document.getElementById('btn-vote-skip');
const voteStatus = document.getElementById('player-vote-status');
const sabotageScreen = document.getElementById('player-sabotage-screen');
const sabotageAudio = document.getElementById('sabotage-audio');
const btnDiagnostic = document.getElementById('btn-diagnostic');
const victoryScreen = document.getElementById('player-victory-screen');
const victoryImage = document.getElementById('victory-image');
const victoryTitle = document.getElementById('victory-title');
const victoryAvatars = document.getElementById('victory-avatars');
const victoryAudio = document.getElementById('victory-audio');
const killedFlash = document.getElementById('player-killed-flash');
const councilAudio = document.getElementById('council-audio');
const gameScreen = document.getElementById('player-game-screen');
const playerAvatar = document.getElementById('player-avatar');
const playerNameEl = document.getElementById('player-name');
const deadBanner = document.getElementById('player-dead-banner');
const progressFill = document.getElementById('player-progress-fill');
const progressText = document.getElementById('player-progress-text');
const missionsList = document.getElementById('player-missions-list');
const btnAppelerConseil = document.getElementById('btn-appeler-conseil');
const btnOutils = document.getElementById('btn-outils');

const modalGeneric = document.getElementById('modal-outils-generic');
const modalRole = document.getElementById('modal-outils-role');
const modalRoleTitre = document.getElementById('modal-role-titre');
const modalRoleDescription = document.getElementById('modal-role-description');
const modalRolePartenaire = document.getElementById('modal-role-partenaire');
const modalRoleIndispo = document.getElementById('modal-role-indispo');
const modalRoleActionsSherif = document.getElementById('modal-role-actions-sherif');
const modalRoleActionsIngenieur = document.getElementById('modal-role-actions-ingenieur');
const modalRoleActionsDetective = document.getElementById('modal-role-actions-detective');
const detectiveDossier = document.getElementById('detective-dossier');
const detectiveHistoriqueMorts = document.getElementById('detective-historique-morts');
const detectiveVotesDetail = document.getElementById('detective-votes-detail');
const detectiveVotesDetailTitle = document.getElementById('detective-votes-detail-title');
const detectiveVotesDetailList = document.getElementById('detective-votes-detail-list');
const medecinToast = document.getElementById('medecin-toast');
const medecinToastText = document.getElementById('medecin-toast-text');
const btnSherifKill = document.getElementById('btn-sherif-kill');
const sherifTargetView = document.getElementById('sherif-target-view');
const sherifTargetList = document.getElementById('sherif-target-list');
const btnSherifCancel = document.getElementById('btn-sherif-cancel');
const btnIngenieurSabotage = document.getElementById('btn-ingenieur-sabotage');
const btnIngenieurCameras = document.getElementById('btn-ingenieur-cameras');
const ingenieurSabotageCountdownEl = document.getElementById('ingenieur-sabotage-countdown');
const ingenieurCamerasCountdownEl = document.getElementById('ingenieur-cameras-countdown');
const modalIngenieurCamerasBadge = document.getElementById('modal-ingenieur-cameras-badge');
const modalIngenieurCamerasScanHint = document.getElementById('modal-ingenieur-cameras-scan-hint');
const modalImposteurCamerasBadge = document.getElementById('modal-imposteur-cameras-badge');
const modalImposteur = document.getElementById('modal-outils-imposteur');
const alliesList = document.getElementById('allies-list');
const btnKill = document.getElementById('btn-kill');
const btnSabotage = document.getElementById('btn-sabotage');
const btnCameras = document.getElementById('btn-cameras');
const killCountdownEl = document.getElementById('kill-countdown');
const sabotageCountdownEl = document.getElementById('sabotage-countdown');
const camerasCountdownEl = document.getElementById('cameras-countdown');
const playerSabotageCountdownEl = document.getElementById('player-sabotage-countdown');
const killTargetView = document.getElementById('kill-target-view');
const killTargetList = document.getElementById('kill-target-list');
const btnKillCancel = document.getElementById('btn-kill-cancel');

const modalMedecin = document.getElementById('modal-outils-medecin');
const modalMedecinIndispo = document.getElementById('modal-medecin-indispo');
const modalMedecinHint = document.getElementById('modal-medecin-hint');
const medecinJoueursList = document.getElementById('medecin-joueurs-list');

const modalSignalement = document.getElementById('modal-signalement-mort');
const signalementTargetList = document.getElementById('signalement-target-list');
const btnSignalementCancel = document.getElementById('btn-signalement-cancel');
const signalementSections = document.querySelectorAll('.modal-signalement-section');

const btnNotesFab = document.getElementById('btn-notes-fab');
const btnNotesFabDot = document.getElementById('btn-notes-fab-dot');
const modalNotes = document.getElementById('modal-notes');
const modalPassword = document.getElementById('modal-password');
const passwordForm = document.getElementById('password-form');
const passwordFormError = document.getElementById('password-form-error');
const passwordFormSuccess = document.getElementById('password-form-success');
const btnPasswordSave = document.getElementById('btn-password-save');
const notesTextarea = document.getElementById('notes-textarea');
const notesStatus = document.getElementById('notes-status');
const btnNotesModifier = document.getElementById('btn-notes-modifier');
const btnNotesEnregistrer = document.getElementById('btn-notes-enregistrer');
const btnNotesSupprimer = document.getElementById('btn-notes-supprimer');

/* ============================================
   Aides
   ============================================ */
function avatarUrl(photo) {
  const nomFichier = (photo || '').trim();
  return nomFichier ? `/img/avatars/${nomFichier}` : DEFAULT_AVATAR_URL;
}

function formatRoleNom(nomRole) {
  const libelles = {
    imposteur: 'Imposteur',
    crewmate: 'Crewmate',
    medecin: 'Médecin',
    sherif: 'Shérif',
    amoureux: 'Amoureux',
    maire: 'Maire',
    tapageur: 'Tapageur',
    ingenieur: 'Ingénieur',
    detective: 'Détective',
  };
  return libelles[nomRole] || String(nomRole || '').replace(/_/g, ' ');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Compare deux identifiants de partie (évite les faux négatifs number vs string). */
function idsPartieIdentiques(idA, idB) {
  return Number(idA) === Number(idB);
}

/** L'événement socket concerne-t-il la partie en cours de ce joueur ? */
function evenementConcerneMaPartie(data) {
  if (!moi) return false;
  if (!jeuActuel || data?.id_jeu == null) return true;
  return idsPartieIdentiques(data.id_jeu, jeuActuel.id);
}

/** URL d'accueil après logout : préserve ?mode=borne sur les postes fixes du lieu. */
function urlAccueilJoueur() {
  return moi?.est_borne_fixe ? '/?mode=borne' : '/';
}

/** Borne fixe : faut-il forcer la déconnexion après fin Conseil/Sabotage ? */
function doitDeconnecterBorneFixe(data) {
  if (!moi?.est_borne_fixe) return false;
  return evenementConcerneMaPartie(data);
}

/**
 * Resynchronise l'état depuis MySQL (veille écran, reconnexion Socket.io, retour réseau).
 * Debounce + jitter pour éviter une rafale de requêtes si plusieurs joueurs déverrouillent
 * en même temps — les événements manqués (Sabotage, Conseil…) sont rattrapés via la BDD.
 */
function planifierResyncEtat() {
  if (!chargementInitialJoueurComplete || deconnexionBorneFixeEnCours || finPartieAffichee) return;
  if (resyncEtatTimer) clearTimeout(resyncEtatTimer);
  const jitter = Math.floor(Math.random() * RESYNC_JITTER_MS);
  resyncEtatTimer = setTimeout(async () => {
    resyncEtatTimer = null;
    await chargerState();
    if (document.visibilityState === 'visible') {
      reprendreAlertesJoueur();
    }
  }, RESYNC_DEBOUNCE_MS + jitter);
}

function onRepriseApplication() {
  if (document.visibilityState === 'visible') {
    planifierResyncEtat();
  }
}

function reprendreAlertesJoueur() {
  AlertesJeu.reprendreSiActif(jeuActuel, {
    sabotage: sabotageAudio,
    council: councilAudio,
  });
}

function enregistrerEcouteursReprise() {
  document.addEventListener('visibilitychange', onRepriseApplication);
  window.addEventListener('pageshow', (event) => {
    // Restauration depuis le cache navigateur (bfcache) sur mobile.
    if (event.persisted) planifierResyncEtat();
  });
  window.addEventListener('online', () => planifierResyncEtat());
}

function arreterDecompteSabotageJoueur() {
  if (stopDecompteSabotageJoueur) {
    stopDecompteSabotageJoueur();
    stopDecompteSabotageJoueur = null;
  }
}

function demarrerDecompteSabotageJoueur() {
  arreterDecompteSabotageJoueur();
  if (!jeuActuel?.sabotage_actif) return;
  stopDecompteSabotageJoueur = demarrerDecompte(
    playerSabotageCountdownEl,
    () => calculerSecondesRestantes(jeuActuel.sabotage_debut_at, jeuActuel.duree_sabotage_minutes),
    { label: 'Temps restant :', indicatif: true }
  );
}

function cooldownLocalRestant(cooldownInitial) {
  if (!cooldownInitial) return 0;
  const ecoule = Math.floor((Date.now() - limitesRecuesAt) / 1000);
  return Math.max(0, cooldownInitial - ecoule);
}

function mettreAJourBoutonLimite(bouton, countdownEl, evalAction, type) {
  if (!evalAction) {
    bouton.disabled = true;
    bouton.classList.add('is-disabled');
    countdownEl.hidden = true;
    return;
  }

  let disponible = evalAction.disponible;
  let texteCountdown = '';

  if (type === 'kill') {
    const cooldown = cooldownLocalRestant(evalAction.cooldown_restant_sec);
    if (cooldown > 0) {
      disponible = false;
      texteCountdown = `Cooldown : ${formaterDecompte(cooldown)}`;
    } else if (evalAction.kills_restants <= 0) {
      disponible = false;
      texteCountdown = 'Limite atteinte avant le Conseil';
    } else {
      texteCountdown = `${evalAction.kills_restants} kill(s) restant(s)`;
    }
  } else if (type === 'sabotage') {
    const cooldown = cooldownLocalRestant(evalAction.cooldown_restant_sec);
    if (jeuActuel?.sabotage_actif) {
      disponible = false;
      texteCountdown = 'Sabotage déjà actif';
    } else if (cooldown > 0) {
      disponible = false;
      texteCountdown = `Cooldown : ${formaterDecompte(cooldown)}`;
    } else if (evalAction.sabotages_restants_entre_conseils <= 0) {
      disponible = false;
      texteCountdown = 'Quota équipe atteint avant le Conseil';
    } else if (evalAction.sabotages_restants_partie <= 0) {
      disponible = false;
      texteCountdown = 'Quota équipe atteint en partie';
    } else {
      texteCountdown = `${evalAction.sabotages_restants_entre_conseils} entre Conseils · ${evalAction.sabotages_restants_partie} en partie (équipe)`;
    }
  } else if (type === 'cameras') {
    const cooldown = cooldownLocalRestant(evalAction.cooldown_restant_sec);
    if (jeuActuel?.sabotage_actif) {
      disponible = false;
      texteCountdown = 'Caméras coupées par le Sabotage';
    } else if (jeuActuel?.brouillage_cameras) {
      disponible = false;
      texteCountdown = 'Caméras déjà brouillées';
    } else if (cooldown > 0) {
      disponible = false;
      texteCountdown = `Cooldown : ${formaterDecompte(cooldown)}`;
    } else if (evalAction.brouillages_restants_entre_conseils <= 0) {
      disponible = false;
      texteCountdown = 'Quota atteint avant le Conseil';
    } else if (evalAction.brouillages_restants_partie <= 0) {
      disponible = false;
      texteCountdown = 'Quota partie atteint';
    } else {
      texteCountdown = `${evalAction.brouillages_restants_entre_conseils} entre Conseils · ${evalAction.brouillages_restants_partie} en partie`;
    }
  }

  bouton.disabled = !disponible;
  bouton.classList.toggle('is-disabled', !disponible);
  countdownEl.hidden = false;
  countdownEl.textContent = texteCountdown;
}

function mettreAJourLimitesImposteur() {
  if (monRole !== 'imposteur' || monEtat !== 'en vie' || !mesLimites) return;
  mettreAJourBoutonLimite(btnKill, killCountdownEl, mesLimites.kill, 'kill');
  if (!jeuActuel?.sabotage_actif) {
    btnSabotage.hidden = false;
    mettreAJourBoutonLimite(btnSabotage, sabotageCountdownEl, mesLimites.sabotage, 'sabotage');
  } else {
    btnSabotage.hidden = true;
    sabotageCountdownEl.hidden = true;
  }
  if (!jeuActuel?.sabotage_actif && !jeuActuel?.brouillage_cameras) {
    btnCameras.hidden = false;
    mettreAJourBoutonLimite(btnCameras, camerasCountdownEl, mesLimites.cameras, 'cameras');
  } else {
    btnCameras.hidden = true;
    camerasCountdownEl.hidden = true;
  }
}

function demarrerIntervalleLimites() {
  if (intervalLimites) clearInterval(intervalLimites);
  intervalLimites = setInterval(() => {
    if (!modalImposteur.hidden) mettreAJourLimitesImposteur();
  }, 1000);
}

function arreterIntervalleLimites() {
  if (intervalLimites) {
    clearInterval(intervalLimites);
    intervalLimites = null;
  }
}

function fermerToutesModales() {
  fermerModalGenerique();
  fermerModalRole();
  fermerModalImposteur();
  fermerModalMedecin();
  fermerModalNotes();
  fermerModalSignalement();
}

function mettreAJourBadgeCameras(badge, visible) {
  if (!badge) return;
  const brouillees = !!jeuActuel?.brouillage_cameras;
  badge.hidden = !visible;
  badge.textContent = brouillees ? '📡 Caméras brouillées' : '📡 Caméras opérationnelles';
  badge.classList.toggle('player-cameras-badge--ok', !brouillees);
  badge.classList.toggle('player-cameras-badge--jammed', brouillees);
}

function peutVoirIndicateurCameras() {
  return monRole === 'imposteur' || monRole === 'ingenieur';
}

function mettreAJourHintScanCamerasModal() {
  if (!modalIngenieurCamerasScanHint) return;
  const visible = monRole === 'ingenieur'
    && monEtat === 'en vie'
    && !jeuActuel?.en_conseil
    && !jeuActuel?.sabotage_actif
    && !!jeuActuel?.brouillage_cameras;
  modalIngenieurCamerasScanHint.hidden = !visible;
}

function mettreAJourIndicateurCameras() {
  const peutVoir = peutVoirIndicateurCameras();
  mettreAJourBadgeCameras(modalImposteurCamerasBadge, peutVoir && monRole === 'imposteur');
  mettreAJourBadgeCameras(modalIngenieurCamerasBadge, peutVoir && monRole === 'ingenieur');
  mettreAJourHintScanCamerasModal();
}

function mettreAJourFabNotes() {
  const visible = !gameScreen.hidden || !sabotageScreen.hidden;
  btnNotesFab.hidden = !visible;
  btnNotesFabDot.hidden = !mesNotes.trim();
}

function afficherStatutNotes(message, type) {
  notesStatus.textContent = message;
  notesStatus.hidden = !message;
  notesStatus.classList.toggle('is-success', type === 'success');
  notesStatus.classList.toggle('is-error', type === 'error');
}

function appliquerModeNotesLecture() {
  notesEnEdition = false;
  notesTextarea.readOnly = true;
  notesTextarea.value = mesNotes;
  btnNotesModifier.hidden = false;
  btnNotesEnregistrer.hidden = true;
  btnNotesSupprimer.disabled = !mesNotes.trim();
}

function appliquerModeNotesEdition() {
  notesEnEdition = true;
  notesTextarea.readOnly = false;
  btnNotesModifier.hidden = true;
  btnNotesEnregistrer.hidden = false;
  btnNotesSupprimer.disabled = false;
  notesTextarea.focus();
}

function ouvrirModalNotes() {
  afficherStatutNotes('', null);
  modalNotes.hidden = false;
  if (mesNotes.trim()) {
    appliquerModeNotesLecture();
  } else {
    appliquerModeNotesEdition();
  }
}

function fermerModalNotes() {
  modalNotes.hidden = true;
  notesEnEdition = false;
  afficherStatutNotes('', null);
  appliquerModeNotesLecture();
}

async function enregistrerNotesJoueur() {
  const contenu = notesTextarea.value.trim();
  btnNotesEnregistrer.disabled = true;
  try {
    const res = await fetch('/api/player/notes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: contenu }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      afficherStatutNotes(data.message || 'Enregistrement impossible.', 'error');
      return;
    }
    mesNotes = data.notes || '';
    appliquerModeNotesLecture();
    mettreAJourFabNotes();
    afficherStatutNotes('Note enregistrée.', 'success');
  } catch (err) {
    console.error('[Joueur] Erreur enregistrement notes :', err);
    afficherStatutNotes('Erreur réseau.', 'error');
  } finally {
    btnNotesEnregistrer.disabled = false;
  }
}

async function supprimerNotesJoueur() {
  if (mesNotes.trim() && !window.confirm('Supprimer ta note pour cette partie ?')) return;

  btnNotesSupprimer.disabled = true;
  try {
    const res = await fetch('/api/player/notes', { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok || !data.success) {
      afficherStatutNotes(data.message || 'Suppression impossible.', 'error');
      return;
    }
    mesNotes = '';
    notesTextarea.value = '';
    appliquerModeNotesLecture();
    mettreAJourFabNotes();
    afficherStatutNotes('Note supprimée.', 'success');
  } catch (err) {
    console.error('[Joueur] Erreur suppression notes :', err);
    afficherStatutNotes('Erreur réseau.', 'error');
  } finally {
    btnNotesSupprimer.disabled = false;
  }
}

function afficherEcranErreur() {
  errorScreen.hidden = false;
  councilScreen.hidden = true;
  voteScreen.hidden = true;
  masquerEcranSabotage();
  victoryScreen.hidden = true;
  gameScreen.hidden = true;
  btnNotesFab.hidden = true;
}

function afficherEcranJeu() {
  errorScreen.hidden = true;
  councilScreen.hidden = true;
  voteScreen.hidden = true;
  masquerEcranSabotage();
  victoryScreen.hidden = true;
  gameScreen.hidden = false;
  mettreAJourIndicateurCameras();
  mettreAJourFabNotes();
}

/* ============================================
   Sabotage — Le Caméléon : remplace TOUT l'écran de jeu par une alerte rouge
   clignotante (masque les missions), avec un bouton "Diagnostic / Outils" inoffensif
   en apparence. Un Crewmate/Médecin n'y voit qu'un message d'erreur générique ; un
   Imposteur en vie y retrouve secrètement sa modale de Kill, par-dessus l'alerte rouge
   — il peut ainsi continuer à tuer pendant le chaos du sabotage, sans jamais se faire
   démasquer (aucune différence visible de l'écran lui-même selon le rôle).
   ============================================ */
function afficherEcranSabotage() {
  errorScreen.hidden = true;
  councilScreen.hidden = true;
  voteScreen.hidden = true;
  victoryScreen.hidden = true;
  gameScreen.hidden = true;
  sabotageScreen.hidden = false;
  sabotageScreen.querySelector('.player-sabotage-screen__icon').textContent = '🚨';
  sabotageScreen.querySelector('.player-sabotage-screen__title').textContent = 'SABOTAGE EN COURS';
  sabotageScreen.querySelector('.player-sabotage-screen__hint').textContent = 'Rends-toi au point de réparation le plus proche !';
  AlertesJeu.jouerAudio(sabotageAudio, { loop: true, type: 'sabotage' });
  demarrerDecompteSabotageJoueur();
  mettreAJourIndicateurCameras();
  mettreAJourFabNotes();
}

function masquerEcranSabotage() {
  sabotageScreen.hidden = true;
  AlertesJeu.arreterAudio(sabotageAudio);
  arreterDecompteSabotageJoueur();
}

/* ============================================
   Conseil — Phase 1 (appel) / Phase 2 (révélation) : remplace TOUT l'écran de jeu.
   Un joueur qui se reconnecte pendant un Conseil retombe automatiquement ici (état
   lu depuis la BDD via `jeu.en_conseil`), sans jamais avoir accès aux missions/Outils.
   ============================================ */
function resetCouncilScreenText() {
  councilScreen.querySelector('.player-council-screen__icon').textContent = '📢';
  councilScreen.querySelector('.player-council-screen__title').textContent = 'Conseil en cours';
  councilScreen.querySelector('.player-council-screen__hint').textContent = 'Écoutez les débats... la partie reprendra bientôt.';
}

function afficherEcranConseil(jouerAudio) {
  errorScreen.hidden = true;
  masquerEcranSabotage();
  victoryScreen.hidden = true;
  gameScreen.hidden = true;
  voteScreen.hidden = true;
  councilScreen.hidden = false;
  btnNotesFab.hidden = true;

  if (jouerAudio) {
    AlertesJeu.jouerAudio(councilAudio, { loop: true, type: 'council' });
  } else {
    AlertesJeu.arreterAudio(councilAudio);
  }
}

function masquerEcranConseil() {
  councilScreen.hidden = true;
  AlertesJeu.arreterAudio(councilAudio);
}

/* ============================================
   Conseil — Mode "vote" : écran de vote (joueurs vivants uniquement)
   ============================================ */
function renderVoteGrid() {
  if (!ciblesVote.length) {
    voteGrid.innerHTML = '<p class="player-vote-status">Aucun joueur à voter.</p>';
    return;
  }

  voteGrid.innerHTML = ciblesVote.map((cible) => {
    const estSelectionne = monVote !== undefined && Number(monVote) === Number(cible.id);
    return `
      <button type="button" class="player-vote-target${estSelectionne ? ' is-selected' : ''}"
              data-id-cible="${cible.id}" ${voteEnCours ? 'disabled' : ''}>
        <img class="player-vote-target__avatar" src="${avatarUrl(cible.photo)}" alt="">
        <span class="player-vote-target__nom">${escapeHtml(cible.nom)}</span>
      </button>
    `;
  }).join('');

  btnVoteSkip.classList.toggle('is-selected', monVote === null);
  btnVoteSkip.disabled = voteEnCours;
}

function messageStatutVote() {
  const base = (() => {
    if (monVote === undefined) return 'Tu n\'as pas encore voté.';
    if (monVote === null) return 'Tu as voté : Passer';
    return 'Vote enregistré — tu peux changer d\'avis.';
  })();
  if (monRole === 'maire') return `${base} (ton vote compte double)`;
  return base;
}

function afficherEcranVote() {
  errorScreen.hidden = true;
  masquerEcranSabotage();
  victoryScreen.hidden = true;
  gameScreen.hidden = true;
  councilScreen.hidden = true;
  AlertesJeu.arreterAudio(councilAudio);
  voteScreen.hidden = false;
  btnNotesFab.hidden = true;
  voteStatus.textContent = messageStatutVote();
  renderVoteGrid();
}

function masquerEcranVote() {
  voteScreen.hidden = true;
}

/**
 * Bascule sur le bon écran pendant un Conseil selon la phase et le mode de vote.
 * Retourne `true` si un écran Conseil/Vote est affiché.
 */
function appliquerEcranConseil() {
  if (!jeuActuel?.en_conseil) return false;

  if (jeuActuel.mode_vote === 'vote' && jeuActuel.phase_conseil === 'vote' && monEtat === 'en vie') {
    afficherEcranVote();
    return true;
  }

  afficherEcranConseil(jeuActuel.phase_conseil === 'appel');
  return true;
}

async function envoyerVote(idCible) {
  if (voteEnCours) return;
  voteEnCours = true;
  renderVoteGrid();
  voteStatus.textContent = 'Envoi du vote...';

  try {
    const res = await fetch('/api/player/vote', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_cible: idCible }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Impossible d\'enregistrer ton vote.');
      return;
    }
    monVote = data.id_cible;
    voteStatus.textContent = messageStatutVote();
  } catch (err) {
    console.error('[Joueur] Erreur réseau lors du vote :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    voteEnCours = false;
    renderVoteGrid();
  }
}

/* ============================================
   Écran de victoire — plein écran, affiché sur tous les écrans sauf l'Admin. Se ferme
   tout seul après un délai (déconnexion + retour à l'accueil, même principe que pour
   la reconnexion pendant un Conseil : jamais de retour possible dans la partie).
   ============================================ */
function afficherEcranVictoire(resultat, victors) {
  finPartieAffichee = true;
  fermerToutesModales();
  errorScreen.hidden = true;
  councilScreen.hidden = true;
  voteScreen.hidden = true;
  masquerEcranSabotage();
  gameScreen.hidden = true;
  victoryScreen.hidden = false;

  const estImposteurs = resultat === 'imposteurs';
  const estAmoureux = resultat === 'amoureux';
  victoryImage.src = estImposteurs
    ? '/images/victory_impostors.png'
    : estAmoureux
      ? '/images/victory_amoureux.png'
      : '/images/victory_crewmates.png';
  victoryImage.alt = estImposteurs
    ? 'Victoire des Imposteurs'
    : estAmoureux
      ? 'Victoire des Amoureux'
      : 'Victoire des Crewmates';
  victoryTitle.textContent = estImposteurs
    ? '🔪 VICTOIRE DES IMPOSTEURS'
    : estAmoureux
      ? '💕 VICTOIRE DES AMOUREUX'
      : '🚀 VICTOIRE DES CREWMATES';
  victoryAvatars.innerHTML = (victors || []).map((v) => `
    <div class="victory-avatar">
      <img src="${avatarUrl(v.photo)}" alt="">
      <span>${escapeHtml(v.nom)}</span>
    </div>
  `).join('');

  victoryAudio.src = estImposteurs
    ? '/audio/victory_impostors.mp3'
    : estAmoureux
      ? '/audio/victory_crewmates.mp3'
      : '/audio/victory_crewmates.mp3';
  AlertesJeu.jouerAudio(victoryAudio, { type: 'victoire' });

  setTimeout(async () => {
    try {
      await fetch('/api/logout', { method: 'POST' });
    } catch (err) {
      console.error('[Joueur] Erreur lors de la déconnexion de fin de partie :', err);
    }
    window.location.replace(urlAccueilJoueur());
  }, DUREE_ECRAN_VICTOIRE_MS);
}

/** Affiche l'écran de victoire si l'action API a déclenché une fin de partie. */
function gererFinPartieApresAction(victoire) {
  if (!victoire?.resultat) return false;
  jeuActuel = null;
  afficherEcranVictoire(victoire.resultat, victoire.victors);
  return true;
}

/* ============================================
   Flash plein écran rouge — UNIQUEMENT lors d'un Kill par un Imposteur
   ============================================ */
function afficherFlashKill() {
  killedFlash.hidden = false;
  setTimeout(() => {
    killedFlash.hidden = true;
    monEtat = 'mort';
    appliquerFiltreEtat();
  }, DUREE_FLASH_KILL_MS);
}

/* ============================================
   Rendu des missions (Interface Furtive : mêmes formulaires pour tout le monde,
   l'imposteur remplit exactement comme un Crewmate — le bypass est côté serveur)
   ============================================ */
function renderMissionBody(mission) {
  const donnees = mission.donnees || {};

  if (mission.type_mission === 'validation_admin') {
    return '<p class="mission-card__hint">🧑‍🏫 Va montrer ça à l\'animateur !</p>';
  }

  if (mission.est_reussie) {
    return '<p class="mission-card__done-label">✅ Mission réussie</p>';
  }

  if (mission.type_mission === 'question_reponse') {
    return `
      <form class="mission-form" data-id-defi="${mission.id_defi}" data-type="question_reponse">
        <input type="text" class="mission-form__input" data-role="reponse" placeholder="Ta réponse" autocomplete="off" required>
        <button type="submit" class="btn-mission-submit">Valider</button>
      </form>`;
  }

  if (mission.type_mission === 'qcm') {
    const options = (donnees.options || []).map((option) => `
      <label class="mission-form__option">
        <input type="radio" name="qcm-${mission.id_defi}" value="${escapeHtml(option.id)}" required>
        <span>${escapeHtml(option.texte)}</span>
      </label>`).join('');
    return `
      <form class="mission-form" data-id-defi="${mission.id_defi}" data-type="qcm">
        <div class="mission-form__options">${options}</div>
        <button type="submit" class="btn-mission-submit">Valider</button>
      </form>`;
  }

  if (mission.type_mission === 'multi_reponses') {
    const elements = (donnees.elements || []).map((element, index) => `
      <label class="mission-form__element">
        <span>${escapeHtml(element.label)}</span>
        <input type="text" data-index="${index}" autocomplete="off" required>
      </label>`).join('');
    return `
      <form class="mission-form" data-id-defi="${mission.id_defi}" data-type="multi_reponses">
        <div class="mission-form__elements">${elements}</div>
        <button type="submit" class="btn-mission-submit">Valider</button>
      </form>`;
  }

  return '';
}

function renderMissionCard(mission) {
  const donnees = mission.donnees || {};
  const card = document.createElement('article');
  card.className = `mission-card${mission.est_reussie ? ' mission-card--done' : ''}`;
  card.dataset.idDefi = mission.id_defi;

  const image = donnees.image_globale
    ? `<img class="mission-card__image" src="${escapeHtml(donnees.image_globale)}" alt="">`
    : '';

  card.innerHTML = `
    <p class="mission-card__titre">${escapeHtml(mission.titre)}</p>
    <p class="mission-card__consigne">${escapeHtml(donnees.consigne || '')}</p>
    ${image}
    ${renderMissionBody(mission)}
  `;

  return card;
}

function renderMissions() {
  missionsList.innerHTML = '';

  if (!mesMissions.length) {
    missionsList.innerHTML = '<p class="player-missions-list__empty">Aucune mission assignée.</p>';
    return;
  }

  mesMissions.forEach((mission) => missionsList.appendChild(renderMissionCard(mission)));
}

function renderProgress() {
  const total = mesMissions.length;
  const reussies = mesMissions.filter((m) => m.est_reussie).length;
  const pourcentage = total > 0 ? Math.round((reussies / total) * 100) : 0;

  progressFill.style.width = `${pourcentage}%`;
  progressText.textContent = `${reussies} / ${total} missions`;
}

/* ============================================
   État Mort : filtre visuel, missions toujours accessibles
   ============================================ */
function appliquerFiltreEtat() {
  const estMort = monEtat === 'mort';
  gameScreen.classList.toggle('is-dead', estMort);
  deadBanner.hidden = !estMort;
  btnAppelerConseil.disabled = estMort;
}

/* ============================================
   Chargement de l'état joueur
   ============================================ */
async function chargerMoi() {
  const res = await fetch('/api/me');
  if (!res.ok) {
    window.location.replace(urlAccueilJoueur());
    return false;
  }
  const data = await res.json();
  moi = data.joueur;
  return true;
}

async function chargerState() {
  if (deconnexionBorneFixeEnCours || finPartieAffichee) return;

  try {
    const res = await fetch('/api/player/state');
    if (!res.ok) {
      afficherEcranErreur();
      return;
    }
    const data = await res.json();
    if (!data.jeu) {
      afficherEcranErreur();
      return;
    }

    jeuActuel = data.jeu;
    monRole = data.role;
    monRoleDescription = data.role_description || '';
    mesCapacitesDisponibles = !!data.capacites_disponibles;
    sherifTirUtilise = !!data.sherif_tir_utilise;
    monPartenaireAmoureux = data.partenaire_amoureux || null;
    mesCiblesSherif = data.cibles_sherif || [];
    mesCiblesSignalement = data.cibles_signalement || [];
    monEtat = data.etat;
    mesMissions = data.missions || [];
    mesAllies = data.allies || [];
    mesCibles = data.cibles || [];
    joueursMedecin = data.joueurs || [];
    dossierDetective = data.dossier_detective || null;
    ciblesVote = data.cibles_vote || [];
    monVote = data.mon_vote !== undefined ? data.mon_vote : undefined;
    mesLimites = data.limites || null;
    mesLimitesIngenieur = data.limites_ingenieur || null;
    mesNotes = data.notes || '';
    limitesRecuesAt = Date.now();

    playerNameEl.textContent = moi.nom;
    playerAvatar.src = avatarUrl(moi.photo);
    playerAvatar.alt = `Avatar de ${moi.nom}`;

    renderMissions();
    renderProgress();
    appliquerFiltreEtat();

    // Un Conseil en cours remplace TOUT l'écran de jeu — y compris après une
    // reconnexion (état lu depuis la BDD, jamais depuis le cache navigateur). Le
    // Conseil est prioritaire sur le Sabotage (plus bloquant) ; à défaut, un Sabotage
    // en cours affiche l'écran Caméléon rouge à la place de l'écran de jeu normal.
    if (jeuActuel.en_conseil) {
      appliquerEcranConseil();
    } else if (jeuActuel.sabotage_actif) {
      masquerEcranConseil();
      afficherEcranSabotage();
    } else {
      masquerEcranConseil();
      afficherEcranJeu();
    }

    if (monRole === 'imposteur' && monEtat === 'en vie') {
      demarrerIntervalleLimites();
    }

    mettreAJourFabNotes();
    mettreAJourSectionSignalement();
  } catch (err) {
    console.error('[Joueur] Erreur de chargement de l\'état :', err);
    afficherEcranErreur();
  }
}

/* ============================================
   Déconnexion & changement de mot de passe
   ============================================ */
document.addEventListener('click', async (event) => {
  if (event.target.closest('[data-action="logout"]')) {
    await fetch('/api/logout', { method: 'POST' });
    window.location.replace(urlAccueilJoueur());
    return;
  }

  if (event.target.closest('[data-action="open-password"]')) {
    ouvrirModalPassword();
  }
});

/* ============================================
   Changement de mot de passe
   ============================================ */
function ouvrirModalPassword() {
  passwordForm.reset();
  passwordFormError.hidden = true;
  passwordFormSuccess.hidden = true;
  btnPasswordSave.disabled = false;
  modalPassword.hidden = false;
  initPasswordToggles(modalPassword);
  document.getElementById('player-mdp-nouveau')?.focus();
}

function fermerModalPassword() {
  modalPassword.hidden = true;
}

modalPassword?.addEventListener('click', (event) => {
  if (event.target === modalPassword) fermerModalPassword();
});

document.querySelector('[data-action="close-password"]')?.addEventListener('click', fermerModalPassword);

passwordForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  passwordFormError.hidden = true;
  passwordFormSuccess.hidden = true;

  const mdp = document.getElementById('player-mdp-nouveau').value;
  const mdpConfirm = document.getElementById('player-mdp-confirm').value;

  if (mdp !== mdpConfirm) {
    passwordFormError.textContent = 'Les mots de passe ne correspondent pas.';
    passwordFormError.hidden = false;
    return;
  }

  btnPasswordSave.disabled = true;

  try {
    const res = await fetch('/api/player/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mdp, mdp_confirm: mdpConfirm }),
    });
    const data = await res.json();

    if (!data.success) {
      passwordFormError.textContent = data.message || 'Erreur lors du changement de mot de passe.';
      passwordFormError.hidden = false;
      btnPasswordSave.disabled = false;
      return;
    }

    passwordFormSuccess.textContent = data.message || 'Mot de passe modifié avec succès.';
    passwordFormSuccess.hidden = false;
    passwordForm.reset();
    setTimeout(() => fermerModalPassword(), 1500);
  } catch (err) {
    console.error('[Joueur] Erreur changement mot de passe :', err);
    passwordFormError.textContent = 'Impossible de contacter le serveur.';
    passwordFormError.hidden = false;
    btnPasswordSave.disabled = false;
  }
});

initPasswordToggles();

/* ============================================
   Soumission d'une mission (le formulaire est identique pour tout le monde ;
   le bypass furtif de l'Imposteur est géré uniquement côté serveur)
   ============================================ */
missionsList.addEventListener('submit', async (event) => {
  const form = event.target.closest('form.mission-form');
  if (!form) return;
  event.preventDefault();

  const idDefi = form.dataset.idDefi;
  const type = form.dataset.type;
  const body = {};

  if (type === 'question_reponse') {
    body.reponse = form.querySelector('[data-role="reponse"]').value;
  } else if (type === 'qcm') {
    const checked = form.querySelector('input[type="radio"]:checked');
    if (!checked) {
      window.alert('Choisis une réponse.');
      return;
    }
    body.reponse = checked.value;
  } else if (type === 'multi_reponses') {
    body.reponses = {};
    form.querySelectorAll('[data-index]').forEach((input) => {
      body.reponses[input.dataset.index] = input.value;
    });
  }

  const submitBtn = form.querySelector('button[type="submit"]');
  submitBtn.disabled = true;

  try {
    const res = await fetch(`/api/player/mission/${idDefi}/submit`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Réponse incorrecte, réessaie !');
      submitBtn.disabled = false;
      return;
    }
    // La mise à jour de la carte (statut "Réussie" + barre de progression) se fait
    // à la réception de l'événement Socket.io `mission:updated`, pas ici directement.
  } catch (err) {
    console.error('[Joueur] Erreur réseau lors de la soumission de la mission :', err);
    window.alert('Erreur réseau, réessaie.');
    submitBtn.disabled = false;
  }
});

/* ============================================
   Appeler le Conseil (visible pour tout le monde)
   ============================================ */
btnAppelerConseil.addEventListener('click', async () => {
  if (!window.confirm('Appeler un Conseil maintenant ?')) return;

  btnAppelerConseil.disabled = true;
  try {
    const res = await fetch('/api/player/conseil', { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Impossible d\'appeler un Conseil.');
      return;
    }
    // Même logique que `council:called` : l'appelant (y compris un Imposteur) bascule
    // immédiatement sur l'écran Conseil sans attendre uniquement le socket.
    if (jeuActuel) {
      jeuActuel.en_conseil = true;
      jeuActuel.phase_conseil = 'appel';
    }
    fermerToutesModales();
    resetCouncilScreenText();
    appliquerEcranConseil();
  } catch (err) {
    console.error('[Joueur] Erreur réseau lors de l\'appel au Conseil :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    btnAppelerConseil.disabled = monEtat === 'mort';
  }
});

/* --- Conseil — Mode "vote" : sélection d'une cible ou Passer --- */
voteGrid.addEventListener('click', async (event) => {
  const btn = event.target.closest('.player-vote-target');
  if (!btn || voteEnCours) return;
  await envoyerVote(Number(btn.dataset.idCible));
});

btnVoteSkip.addEventListener('click', async () => {
  if (voteEnCours) return;
  await envoyerVote(null);
});

/* ============================================
   Menu "Outils" — Le Caméléon : le bouton est identique pour tout le monde, seul
   le CONTENU de la modale change selon le rôle (jamais visible depuis l'extérieur).
   ============================================ */
function ouvrirModalGenerique() {
  mettreAJourSectionSignalement();
  modalGeneric.hidden = false;
}

function fermerModalGenerique() {
  modalGeneric.hidden = true;
}

function renderAllies() {
  if (!mesAllies.length) {
    alliesList.innerHTML = '<li class="allies-list__empty">Tu es seul...</li>';
    return;
  }
  alliesList.innerHTML = mesAllies.map((allie) => `
    <li class="allies-list__item${allie.etat === 'mort' ? ' is-dead' : ''}">
      <img src="${avatarUrl(allie.photo)}" alt="">
      <span>${escapeHtml(allie.nom)}</span>
      <span class="allies-list__etat">${allie.etat === 'mort' ? '💀' : '🟢'}</span>
    </li>
  `).join('');
}

function ouvrirModalImposteur() {
  renderAllies();
  killTargetView.hidden = true;
  mettreAJourLimitesImposteur();
  mettreAJourIndicateurCameras();
  modalImposteur.hidden = false;
}

function fermerModalImposteur() {
  modalImposteur.hidden = true;
  killTargetView.hidden = true;
}

/* --- Médecin (Monitoring) : voit l'état RÉEL de tous les joueurs en direct --- */
function renderMedecinList() {
  if (!joueursMedecin.length) {
    medecinJoueursList.innerHTML = '<li class="medecin-joueurs-list__empty">Aucun participant.</li>';
    return;
  }
  medecinJoueursList.innerHTML = joueursMedecin.map((joueur) => `
    <li class="medecin-joueurs-list__item${joueur.etat === 'mort' ? ' is-dead' : ''}">
      <img src="${avatarUrl(joueur.photo)}" alt="">
      <span>${escapeHtml(joueur.nom)}</span>
      <span class="medecin-joueurs-list__etat">${joueur.etat === 'mort' ? '💀 Mort' : '❤️ En vie'}</span>
    </li>
  `).join('');
}

function mettreAJourModalMedecin() {
  const indispo = monEtat !== 'en vie' || !mesCapacitesDisponibles;
  modalMedecinIndispo.hidden = !indispo;
  modalMedecinHint.hidden = indispo;
  medecinJoueursList.hidden = indispo;
}

function ouvrirModalMedecin() {
  mettreAJourModalMedecin();
  if (modalMedecinIndispo.hidden) renderMedecinList();
  mettreAJourSectionSignalement();
  modalMedecin.hidden = false;
}

function fermerModalMedecin() {
  modalMedecin.hidden = true;
}

/* --- Détective : dossier d'enquête (après chaque Conseil) --- */
function formaterHeureJournal(heure) {
  if (!heure) return '';
  const date = new Date(heure);
  if (Number.isNaN(date.getTime())) return String(heure);
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function fermerDetailVotesDetective() {
  if (detectiveVotesDetail) detectiveVotesDetail.hidden = true;
  if (detectiveDossier) detectiveDossier.hidden = false;
  document.querySelector('.detective-historique')?.removeAttribute('hidden');
}

function ouvrirDetailVotesDetective(round) {
  if (!detectiveVotesDetail || !round) return;
  detectiveVotesDetailTitle.textContent = `Votes — ${round.periode_label}`;
  if (!round.vote?.votes?.length) {
    detectiveVotesDetailList.innerHTML = '<li class="detective-votes-list__empty">Aucun vote enregistré pour ce Conseil.</li>';
  } else {
    detectiveVotesDetailList.innerHTML = round.vote.votes.map((v) => `
      <li class="detective-votes-list__item">
        <span class="detective-votes-list__votant">${escapeHtml(v.votant)}</span>
        <span class="detective-votes-list__arrow">→</span>
        <span class="detective-votes-list__cible">${escapeHtml(v.cible)}</span>
      </li>
    `).join('');
  }
  detectiveDossier.hidden = true;
  document.querySelector('.detective-historique')?.setAttribute('hidden', '');
  detectiveVotesDetail.hidden = false;
}

function renderDetectiveDossier() {
  if (!detectiveDossier) return;
  fermerDetailVotesDetective();

  const rounds = dossierDetective?.rounds || [];
  const historique = dossierDetective?.historique_morts || [];

  if (!rounds.length) {
    detectiveDossier.innerHTML = '<p class="detective-dossier__empty">Aucun Conseil terminé pour l\'instant.<br><small>Le dossier se met à jour à chaque fin de Conseil.</small></p>';
  } else {
    detectiveDossier.innerHTML = rounds.map((round) => {
      const mortsHtml = round.morts?.length
        ? round.morts.map((m) => `
          <li class="detective-morts-list__item">
            <span class="detective-morts-list__heure">${escapeHtml(formaterHeureJournal(m.heure))}</span>
            <span class="detective-morts-list__nom">${escapeHtml(m.nom)}</span>
            <span class="detective-morts-list__cause">${escapeHtml(m.cause)}</span>
          </li>`).join('')
        : '<li class="detective-morts-list__empty">Aucune mort sur cette période.</li>';

      const sabotagesHtml = round.sabotages?.length
        ? round.sabotages.map((s) => `
          <li class="detective-events-list__item">
            <span class="detective-events-list__heure">${escapeHtml(formaterHeureJournal(s.heure))}</span>
            <span>${escapeHtml(s.libelle)}</span>
          </li>`).join('')
        : '<li class="detective-events-list__empty">Aucun sabotage.</li>';

      const conseilHtml = round.conseil
        ? `<p class="detective-round__conseil">${escapeHtml(round.conseil.message || 'Conseil')}</p>`
        : '';

      return `
        <article class="detective-round" data-conseil-numero="${round.conseil_numero}">
          <h3 class="detective-round__title">${escapeHtml(round.periode_label)}</h3>
          ${conseilHtml}
          <p class="detective-round__section-title">💀 Morts</p>
          <ul class="detective-morts-list">${mortsHtml}</ul>
          <p class="detective-round__section-title">💣 Sabotages / caméras</p>
          <ul class="detective-events-list">${sabotagesHtml}</ul>
          <button type="button" class="detective-round__votes-btn" data-action="detective-votes" data-conseil-numero="${round.conseil_numero}">
            🗳️ Votes — ${escapeHtml(round.vote?.resume || 'Voir le détail')}
          </button>
        </article>`;
    }).join('');
  }

  if (detectiveHistoriqueMorts) {
    if (!historique.length) {
      detectiveHistoriqueMorts.innerHTML = '<li class="detective-morts-list__empty">Aucune mort révélée.</li>';
    } else {
      detectiveHistoriqueMorts.innerHTML = historique.map((m) => `
        <li class="detective-morts-list__item">
          <span class="detective-morts-list__heure">${escapeHtml(formaterHeureJournal(m.heure))}</span>
          <span class="detective-morts-list__nom">${escapeHtml(m.nom)}</span>
          <span class="detective-morts-list__cause">${escapeHtml(m.cause)}</span>
        </li>`).join('');
    }
  }
}

function afficherToastMedecin(message) {
  if (!medecinToast || !medecinToastText) return;
  medecinToastText.textContent = message || 'Un joueur vient d\'être éliminé.';
  medecinToast.hidden = false;
  AlertesJeu.vibrer('mort');
  clearTimeout(afficherToastMedecin._timer);
  afficherToastMedecin._timer = setTimeout(() => {
    medecinToast.hidden = true;
  }, 3500);
}

function ingenieurPeutResoudreSabotage() {
  const conseil = !!jeuActuel?.en_conseil;
  const mort = monEtat !== 'en vie';
  const sabotageActif = !!jeuActuel?.sabotage_actif;
  const restants = mesLimitesIngenieur?.sabotage?.reparations_restants ?? 0;
  // Recalcul côté client : `disponible` du serveur peut être périmé après sabotage:started.
  return !conseil && !mort && sabotageActif && restants > 0;
}

function ingenieurPeutReparerCameras() {
  const conseil = !!jeuActuel?.en_conseil;
  const mort = monEtat !== 'en vie';
  const sabotageActif = !!jeuActuel?.sabotage_actif;
  const camerasBrouillees = !!jeuActuel?.brouillage_cameras;
  const recharges = mesLimitesIngenieur?.cameras?.recharges_restants ?? 0;
  return !conseil && !mort && !sabotageActif && camerasBrouillees && recharges > 0;
}

function mettreAJourSectionSignalement() {
  const visible = monEtat === 'en vie' && monRole !== 'imposteur' && !jeuActuel?.en_conseil && mesCiblesSignalement.length > 0;
  signalementSections.forEach((section) => {
    section.hidden = !visible;
  });
}

function renderSignalementTargets() {
  if (!mesCiblesSignalement.length) {
    signalementTargetList.innerHTML = '<li class="kill-target-list__empty">Aucun joueur disponible.</li>';
    return;
  }
  signalementTargetList.innerHTML = mesCiblesSignalement.map((cible) => `
    <li class="kill-target-list__item" data-id="${cible.id}">
      <img src="${avatarUrl(cible.photo)}" alt="">
      <span>${escapeHtml(cible.nom)}</span>
    </li>
  `).join('');
}

function ouvrirModalSignalement() {
  renderSignalementTargets();
  modalSignalement.hidden = false;
}

function fermerModalSignalement() {
  modalSignalement.hidden = true;
}

function mettreAJourActionsRoleModal() {
  const indispo = monEtat !== 'en vie' || jeuActuel?.en_conseil
    || (jeuActuel?.sabotage_actif && monRole !== 'ingenieur');

  modalRoleIndispo.hidden = !indispo || monRole === 'crewmate' || monRole === 'amoureux' || monRole === 'maire' || monRole === 'tapageur';

  modalRoleActionsSherif.hidden = monRole !== 'sherif';
  modalRoleActionsIngenieur.hidden = monRole !== 'ingenieur';
  modalRoleActionsDetective.hidden = monRole !== 'detective' || indispo;

  // Imposteur mort : affiche le rôle sans actions secrètes
  if (monRole === 'imposteur' && monEtat !== 'en vie') {
    modalRoleActionsSherif.hidden = true;
    modalRoleActionsIngenieur.hidden = true;
    modalRoleActionsDetective.hidden = true;
    modalRoleIndispo.hidden = true;
    return;
  }

  if (monRole === 'sherif') {
    const tirDispo = !indispo && !sherifTirUtilise && mesCiblesSherif.length > 0;
    btnSherifKill.disabled = !tirDispo;
    btnSherifKill.classList.toggle('is-disabled', !tirDispo);
    if (sherifTirUtilise) {
      btnSherifKill.textContent = '🔫 Tir déjà utilisé';
    }
  }

  if (monRole === 'ingenieur') {
    const sabotageActif = !!jeuActuel?.sabotage_actif;
    const evalSabotage = mesLimitesIngenieur?.sabotage;
    const evalCameras = mesLimitesIngenieur?.cameras;

    btnIngenieurSabotage.hidden = !sabotageActif;
    btnIngenieurSabotage.disabled = !ingenieurPeutResoudreSabotage();
    ingenieurSabotageCountdownEl.hidden = !sabotageActif;
    ingenieurSabotageCountdownEl.textContent = evalSabotage
      ? `${evalSabotage.reparations_restants} réparation(s) restante(s)`
      : '';

    const camerasHorsSabotage = !sabotageActif && !!jeuActuel?.brouillage_cameras;
    btnIngenieurCameras.hidden = !camerasHorsSabotage;
    btnIngenieurCameras.disabled = !ingenieurPeutReparerCameras();
    ingenieurCamerasCountdownEl.hidden = !camerasHorsSabotage;
    ingenieurCamerasCountdownEl.textContent = evalCameras
      ? `${evalCameras.recharges_restants} recharge(s) restante(s)`
      : '';
  }
}

function ouvrirModalRole() {
  modalRoleTitre.textContent = formatRoleNom(monRole);
  modalRoleDescription.textContent = monRoleDescription || 'Aucune description.';

  if (monRole === 'amoureux' && monPartenaireAmoureux) {
    modalRolePartenaire.hidden = false;
    modalRolePartenaire.textContent = `💕 Partenaire : ${monPartenaireAmoureux.nom} (${monPartenaireAmoureux.etat === 'mort' ? '💀 mort' : '❤️ en vie'})`;
  } else {
    modalRolePartenaire.hidden = true;
  }

  sherifTargetView.hidden = true;
  mettreAJourActionsRoleModal();
  mettreAJourIndicateurCameras();
  mettreAJourSectionSignalement();
  if (monRole === 'detective') renderDetectiveDossier();
  modalRole.hidden = false;
}

function fermerModalRole() {
  modalRole.hidden = true;
  sherifTargetView.hidden = true;
  fermerDetailVotesDetective();
}

function renderSherifTargets() {
  if (!mesCiblesSherif.length) {
    sherifTargetList.innerHTML = '<li class="kill-target-list__empty">Aucune cible disponible.</li>';
    return;
  }
  sherifTargetList.innerHTML = mesCiblesSherif.map((cible) => `
    <li class="kill-target-list__item" data-id="${cible.id}">
      <img src="${avatarUrl(cible.photo)}" alt="">
      <span>${escapeHtml(cible.nom)}</span>
    </li>
  `).join('');
}

btnOutils.addEventListener('click', () => {
  if (monRole === 'imposteur' && monEtat === 'en vie') {
    ouvrirModalImposteur();
  } else if (monRole === 'medecin') {
    ouvrirModalMedecin();
  } else if (monRole) {
    ouvrirModalRole();
  } else {
    ouvrirModalGenerique();
  }
});

document.querySelectorAll('[data-action="close-generic"]').forEach((btn) => btn.addEventListener('click', fermerModalGenerique));
document.querySelectorAll('[data-action="close-role"]').forEach((btn) => btn.addEventListener('click', fermerModalRole));
document.querySelectorAll('[data-action="close-imposteur"]').forEach((btn) => btn.addEventListener('click', fermerModalImposteur));
document.querySelectorAll('[data-action="close-medecin"]').forEach((btn) => btn.addEventListener('click', fermerModalMedecin));
document.querySelectorAll('[data-action="close-notes"]').forEach((btn) => btn.addEventListener('click', fermerModalNotes));
document.querySelectorAll('[data-action="close-signalement"]').forEach((btn) => btn.addEventListener('click', fermerModalSignalement));
detectiveDossier?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-action="detective-votes"]');
  if (!btn) return;
  const numero = Number(btn.dataset.conseilNumero);
  const round = (dossierDetective?.rounds || []).find((r) => r.conseil_numero === numero);
  ouvrirDetailVotesDetective(round);
});

document.querySelector('[data-action="detective-votes-back"]')?.addEventListener('click', fermerDetailVotesDetective);

modalGeneric.addEventListener('click', (event) => { if (event.target === modalGeneric) fermerModalGenerique(); });
modalRole.addEventListener('click', (event) => { if (event.target === modalRole) fermerModalRole(); });
modalImposteur.addEventListener('click', (event) => { if (event.target === modalImposteur) fermerModalImposteur(); });
modalMedecin.addEventListener('click', (event) => { if (event.target === modalMedecin) fermerModalMedecin(); });
modalNotes.addEventListener('click', (event) => { if (event.target === modalNotes) fermerModalNotes(); });
modalSignalement.addEventListener('click', (event) => { if (event.target === modalSignalement) fermerModalSignalement(); });

document.querySelectorAll('.btn-signalement-mort').forEach((btn) => {
  btn.addEventListener('click', ouvrirModalSignalement);
});

btnSignalementCancel.addEventListener('click', fermerModalSignalement);

signalementTargetList.addEventListener('click', async (event) => {
  const item = event.target.closest('.kill-target-list__item');
  if (!item || !item.dataset.id) return;

  const idActeur = item.dataset.id;
  const nom = item.querySelector('span').textContent;
  if (!window.confirm(`Confirmer ta mort et désigner ${nom} ?`)) return;

  try {
    const res = await fetch(`/api/player/signalement-mort/${idActeur}`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert('Action impossible.');
      await chargerState();
      return;
    }
    fermerModalSignalement();
    fermerToutesModales();
    if (gererFinPartieApresAction(data.victoire)) return;
    // Flash rouge via socket `player:killed` — aucune info sur le rôle du suspect.
    await chargerState();
  } catch (err) {
    console.error('[Joueur] Erreur réseau signalement de mort :', err);
    window.alert('Erreur réseau, réessaie.');
  }
});

btnNotesFab.addEventListener('click', ouvrirModalNotes);
btnNotesModifier.addEventListener('click', appliquerModeNotesEdition);
btnNotesEnregistrer.addEventListener('click', enregistrerNotesJoueur);
btnNotesSupprimer.addEventListener('click', supprimerNotesJoueur);

/* --- Shérif : tir unique --- */
btnSherifKill.addEventListener('click', () => {
  renderSherifTargets();
  sherifTargetView.hidden = false;
});

btnSherifCancel.addEventListener('click', () => {
  sherifTargetView.hidden = true;
});

sherifTargetList.addEventListener('click', async (event) => {
  const item = event.target.closest('.kill-target-list__item');
  if (!item) return;

  const idCible = item.dataset.id;
  const nom = item.querySelector('span').textContent;
  if (!window.confirm(`Tirer sur ${nom} ? Si ce n'est pas un Imposteur, tu mourras.`)) return;

  try {
    const res = await fetch(`/api/player/sherif/kill/${idCible}`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Tir impossible.');
      await chargerState();
      return;
    }
    fermerModalRole();
    if (gererFinPartieApresAction(data.victoire)) return;
    if (data.resultat === 'sherif_elimine') {
      window.alert('Mauvaise cible… tu as été éliminé.');
    } else {
      window.alert('Imposteur éliminé ! Tu as survécu.');
    }
    await chargerState();
  } catch (err) {
    console.error('[Joueur] Erreur réseau tir Shérif :', err);
    window.alert('Erreur réseau, réessaie.');
  }
});

/* --- Ingénieur : résolution Sabotage / caméras --- */
async function resoudreSabotageIngenieur() {
  if (!window.confirm('Résoudre le Sabotage instantanément ?')) return;
  try {
    const res = await fetch('/api/player/sabotage/resoudre', { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Résolution impossible.');
      await chargerState();
      return;
    }
    if (jeuActuel) {
      jeuActuel.sabotage_actif = false;
      jeuActuel.sabotage_debut_at = null;
      jeuActuel.brouillage_cameras = false;
    }
    fermerModalRole();
    masquerEcranSabotage();
    afficherEcranJeu();
    await chargerState();
  } catch (err) {
    console.error('[Joueur] Erreur résolution Sabotage (Ingénieur) :', err);
    window.alert('Erreur réseau, réessaie.');
  }
}

btnIngenieurSabotage.addEventListener('click', resoudreSabotageIngenieur);

btnIngenieurCameras.addEventListener('click', async () => {
  if (!window.confirm('Réparer les caméras instantanément ?')) return;
  try {
    const res = await fetch('/api/player/cameras/reparer', { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Réparation impossible.');
      await chargerState();
      return;
    }
    if (jeuActuel) jeuActuel.brouillage_cameras = false;
    await chargerState();
    mettreAJourActionsRoleModal();
    window.alert('Caméras réparées !');
  } catch (err) {
    console.error('[Joueur] Erreur réparation caméras (Ingénieur) :', err);
    window.alert('Erreur réseau, réessaie.');
  }
});

/* --- KILL --- */
function renderKillTargets() {
  if (!mesCibles.length) {
    killTargetList.innerHTML = '<li class="kill-target-list__empty">Aucune cible disponible.</li>';
    return;
  }
  killTargetList.innerHTML = mesCibles.map((cible) => `
    <li class="kill-target-list__item" data-id="${cible.id}">
      <img src="${avatarUrl(cible.photo)}" alt="">
      <span>${escapeHtml(cible.nom)}</span>
    </li>
  `).join('');
}

btnKill.addEventListener('click', () => {
  renderKillTargets();
  killTargetView.hidden = false;
});

btnKillCancel.addEventListener('click', () => {
  killTargetView.hidden = true;
});

killTargetList.addEventListener('click', async (event) => {
  const item = event.target.closest('.kill-target-list__item');
  if (!item) return;

  const idCible = item.dataset.id;
  const nom = item.querySelector('span').textContent;
  if (!window.confirm(`Éliminer ${nom} ? Cette action est irréversible.`)) return;

  try {
    const res = await fetch(`/api/player/kill/${idCible}`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Élimination impossible.');
      await chargerState();
      return;
    }
    fermerModalImposteur();
    if (gererFinPartieApresAction(data.victoire)) return;
    mesCibles = mesCibles.filter((cible) => String(cible.id) !== String(idCible));
    await chargerState();
  } catch (err) {
    console.error('[Joueur] Erreur réseau lors de l\'élimination :', err);
    window.alert('Erreur réseau, réessaie.');
  }
});

/* --- Sabotage --- */
btnSabotage.addEventListener('click', async () => {
  if (!window.confirm('Déclencher un sabotage ?')) return;

  btnSabotage.disabled = true;
  try {
    const res = await fetch('/api/player/sabotage', { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Sabotage impossible.');
      await chargerState();
      return;
    }
    if (data.sabotage_debut_at && jeuActuel) {
      jeuActuel.sabotage_debut_at = data.sabotage_debut_at;
    }
    // Même logique que `sabotage:started` : le saboteur (Imposteur) bascule tout de suite
    // sur l'écran rouge, sans dépendre uniquement du socket (évite de rester sur l'écran de jeu).
    if (jeuActuel) {
      jeuActuel.sabotage_actif = true;
    }
    fermerToutesModales();
    afficherEcranSabotage();
  } catch (err) {
    console.error('[Joueur] Erreur réseau lors du sabotage :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    btnSabotage.disabled = false;
  }
});

/* --- Brouillage des Caméras (Salle de Sécurité) — indépendant du Sabotage classique :
   n'affecte ni le téléphone ni le Projecteur, uniquement `views/security`. --- */
btnCameras.addEventListener('click', async () => {
  if (!window.confirm('Brouiller les caméras de la Salle de Sécurité ?')) return;

  btnCameras.disabled = true;
  try {
    const res = await fetch('/api/player/cameras/jam', { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Brouillage impossible.');
      await chargerState();
      return;
    }
    if (jeuActuel) {
      jeuActuel.brouillage_cameras = true;
    }
    btnCameras.hidden = true;
  } catch (err) {
    console.error('[Joueur] Erreur réseau lors du brouillage des caméras :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    btnCameras.disabled = false;
  }
});

/* --- Bouton "Diagnostic / Outils" de l'écran Sabotage : Le Caméléon --------------
   Bouton strictement identique en apparence pour tout le monde. Seul le comportement
   au clic change selon le rôle (jamais visible depuis l'extérieur) :
   - Crewmate (ou Imposteur mort) : modale générique / rôle sans action.
   - Médecin / Détective / Shérif en vie : modale avec message « Capacités indisponibles ».
   - Ingénieur en vie : ouvre la modale Outils avec ses actions (résolution Sabotage…).
   - Imposteur en vie : ouvre secrètement la modale de Kill par-dessus l'alerte rouge. */
btnDiagnostic.addEventListener('click', () => {
  if (monRole === 'imposteur' && monEtat === 'en vie') {
    ouvrirModalImposteur();
  } else if (monRole === 'ingenieur' && monEtat === 'en vie') {
    ouvrirModalRole();
  } else if (monEtat === 'en vie') {
    // Sabotage : accès aux Outils (signalement de mort) pour les joueurs vivants
    if (monRole === 'medecin') {
      ouvrirModalMedecin();
    } else if (monRole) {
      ouvrirModalRole();
    } else {
      ouvrirModalGenerique();
    }
  } else {
    window.alert('Erreur système. Veuillez réparer physiquement.');
  }
});

/* ============================================
   Socket.io — Temps réel
   ============================================ */
socket.on('connect', () => {
  console.log('[Joueur] Connecté au serveur');
  if (moi) socket.emit('player:join', { id_joueur: moi.id });
  planifierResyncEtat();
});

socket.on('mission:updated', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id || data.id_joueur !== moi.id) return;

  const mission = mesMissions.find((m) => m.id_defi === data.id_defi);
  if (mission) mission.est_reussie = true;

  renderMissions();
  renderProgress();
});

// Émis UNIQUEMENT à la victime elle-même (room `player:<id>`) — Kill Imposteur en
// pleine partie OU élimination manuelle Admin hors Conseil. Déclenche le flash rouge
// plein écran ; les autres joueurs ne reçoivent RIEN (cf. Refonte affichage des morts).
socket.on('player:killed', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id) return;
  afficherFlashKill();
});
socket.on('player:limites-updated', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id || monRole !== 'imposteur') return;
  mesLimites = data.limites || null;
  limitesRecuesAt = Date.now();
  if (data.cibles) {
    mesCibles = data.cibles;
    if (!killTargetView.hidden) renderKillTargets();
  }
  if (data.allies) {
    mesAllies = data.allies;
    if (!modalImposteur.hidden) renderAllies();
  }
  if (!modalImposteur.hidden) mettreAJourLimitesImposteur();
});

socket.on('player:jeu-regles-updated', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id) return;
  if (data.duree_conseil_minutes != null) jeuActuel.duree_conseil_minutes = data.duree_conseil_minutes;
  if (data.duree_sabotage_minutes != null) jeuActuel.duree_sabotage_minutes = data.duree_sabotage_minutes;
  demarrerDecompteSabotageJoueur();
  reprendreAlertesJoueur();
});

socket.on('player:limites-ingenieur-updated', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id || monRole !== 'ingenieur') return;
  mesLimitesIngenieur = data.limites_ingenieur || null;
  if (!modalRole.hidden) mettreAJourActionsRoleModal();
});

socket.on('player:eliminated', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id || data.id_joueur !== moi.id) return;
  afficherFlashKill();
});

// Reçu par les Imposteurs uniquement en pratique (room `player:<id>` de la victime,
// mais un Imposteur n'est jamais lui-même notifié de son propre kill) — conservé par
// sécurité si jamais un allié meurt (élimination manuelle Admin d'un allié imposteur).
socket.on('medecin:etat-joueurs', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id) return;
  if (monRole !== 'medecin') return;
  joueursMedecin = data.joueurs || [];
  if (!modalMedecin.hidden) renderMedecinList();
});

socket.on('medecin:alerte-mort', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id) return;
  if (monRole !== 'medecin') return;
  afficherToastMedecin(data?.message);
});

socket.on('detective:dossier-updated', (data) => {
  if (!jeuActuel || data.id_jeu !== jeuActuel.id) return;
  if (monRole !== 'detective') return;
  dossierDetective = data.dossier || null;
  if (!modalRole.hidden) renderDetectiveDossier();
});

// Sabotage — Le Caméléon : remplace TOUT l'écran de jeu par l'alerte rouge, quel que
// soit le déclencheur (Imposteur via le bouton "💣 Sabotage", ou Admin via le Tableau
// de bord Live). Un Conseil en cours reste prioritaire (déjà plus bloquant) : on met
// simplement à jour le drapeau, l'écran ne changera qu'à la fin du Conseil.
socket.on('sabotage:started', (data) => {
  if (!jeuActuel || !idsPartieIdentiques(data.id_jeu, jeuActuel.id)) return;
  jeuActuel.sabotage_actif = true;
  jeuActuel.brouillage_cameras = true;
  if (data.sabotage_debut_at) jeuActuel.sabotage_debut_at = data.sabotage_debut_at;
  if (monRole !== 'ingenieur') mesCapacitesDisponibles = false;
  if (jeuActuel.en_conseil) return;
  fermerToutesModales();
  afficherEcranSabotage();
  if (monRole === 'ingenieur') chargerState();
});

socket.on('tapageur:mort', (data) => {
  if (!jeuActuel || !idsPartieIdentiques(data.id_jeu, jeuActuel.id)) return;
  window.alert(data.message || 'Le Tapageur est mort !');
});

socket.on('sabotage:ended', async (data) => {
  if (!evenementConcerneMaPartie(data)) return;

  if (doitDeconnecterBorneFixe(data)) {
    if (jeuActuel?.en_conseil) {
      jeuActuel.sabotage_actif = false;
      jeuActuel.sabotage_debut_at = null;
      return;
    }
    jeuActuel = null;
    fermerToutesModales();
    forcerReconnexionFinSabotage();
    return;
  }

  // Téléphone : reprendre l'écran adapté (jeu ou Conseil) sans déconnexion.
  fermerToutesModales();
  resetCouncilScreenText();
  await chargerState();
});

// Brouillage des caméras (Salle de Sécurité) — indépendant du Sabotage classique :
// ne change AUCUN écran côté téléphone, juste l'état local (pour masquer/réafficher
// le bouton "📡 Brouiller les Caméras" dans la modale Imposteur si elle est ouverte).
socket.on('camera:jammed', (data) => {
  if (!jeuActuel || !idsPartieIdentiques(data.id_jeu, jeuActuel.id)) return;
  jeuActuel.brouillage_cameras = true;
  mettreAJourIndicateurCameras();
  if (!modalImposteur.hidden) mettreAJourLimitesImposteur();
  if (monRole === 'ingenieur') {
    if (!modalRole.hidden) mettreAJourActionsRoleModal();
    else chargerState();
  }
});

socket.on('camera:fixed', (data) => {
  if (!jeuActuel || !idsPartieIdentiques(data.id_jeu, jeuActuel.id)) return;
  jeuActuel.brouillage_cameras = false;
  mettreAJourIndicateurCameras();
  if (!modalImposteur.hidden) mettreAJourLimitesImposteur();
  if (!modalRole.hidden) mettreAJourActionsRoleModal();
});

/* --- Conseil — Phase 1/2/3 : remplace tout l'écran, aucun rechargement de page --- */
socket.on('council:called', (data) => {
  if (!jeuActuel || !idsPartieIdentiques(data.id_jeu, jeuActuel.id)) return;
  jeuActuel.en_conseil = true;
  jeuActuel.phase_conseil = 'appel';
  fermerToutesModales();
  resetCouncilScreenText();
  appliquerEcranConseil();
});

// Phase 2 : l'audio se coupe — les joueurs restent sur l'écran Conseil (discussion).
socket.on('council:audio_stopped', (data) => {
  if (!jeuActuel || !idsPartieIdentiques(data.id_jeu, jeuActuel.id)) return;
  jeuActuel.phase_conseil = 'revele';
  AlertesJeu.arreterAudio(councilAudio);
  appliquerEcranConseil();
});

// Mode "vote" : ouverture du scrutin — les vivants basculent sur l'écran de vote.
socket.on('council:vote_opened', async (data) => {
  if (!jeuActuel || !idsPartieIdentiques(data.id_jeu, jeuActuel.id)) return;
  jeuActuel.phase_conseil = 'vote';
  await chargerState();
});

// Mode "vote" : clôture — retour à l'écran d'attente (résultats sur le projecteur).
socket.on('council:vote_closed', (data) => {
  if (!jeuActuel || !idsPartieIdentiques(data.id_jeu, jeuActuel.id)) return;
  jeuActuel.phase_conseil = 'resultat';
  councilScreen.querySelector('.player-council-screen__hint').textContent = 'Résultats en cours sur le projecteur...';
  appliquerEcranConseil();
});

// Phase 3 (Éjection manuelle) : aucun changement d'écran côté téléphone.
socket.on('council:ejection', () => {});

// Sécurité "bornes fixes" (postes partagés par plusieurs joueurs, contrairement à un
// téléphone personnel) : à la fin d'un Conseil, on NE reprend JAMAIS automatiquement
// la session du dernier joueur connecté — un autre joueur pourrait sinon continuer à
// jouer avec le compte resté ouvert sur la borne. On force donc une reconnexion par
// identifiants, exactement comme une fin de partie. Ce mécanisme est spécifique à
// player.js : la session Admin n'est JAMAIS concernée (admin.js n'appelle jamais
// `/api/logout` en réaction à `council:ended`, et chaque navigateur ne déconnecte que
// SA PROPRE session via son propre appel fetch — aucun risque de casser la session de
// l'animateur qui pilote le Conseil depuis le Tableau de bord).
socket.on('council:ended', async (data) => {
  if (!evenementConcerneMaPartie(data)) return;

  if (doitDeconnecterBorneFixe(data)) {
    jeuActuel = null;
    fermerToutesModales();
    forcerReconnexionFinConseil();
    return;
  }

  // Téléphone : reprendre la partie (missions ou sabotage si encore actif).
  fermerToutesModales();
  resetCouncilScreenText();
  await chargerState();
});

function forcerReconnexionFinConseil() {
  afficherEcranConseil(false);
  councilScreen.querySelector('.player-council-screen__icon').textContent = '🔒';
  councilScreen.querySelector('.player-council-screen__title').textContent = 'Conseil terminé';
  councilScreen.querySelector('.player-council-screen__hint').textContent = 'Reconnexion nécessaire pour continuer...';

  forcerDeconnexionEtRetourAccueil();
}

function forcerReconnexionFinSabotage() {
  afficherEcranSabotage();
  AlertesJeu.arreterAudio(sabotageAudio);
  btnDiagnostic.hidden = true;
  sabotageScreen.querySelector('.player-sabotage-screen__icon').textContent = '🔒';
  sabotageScreen.querySelector('.player-sabotage-screen__title').textContent = 'Sabotage résolu';
  sabotageScreen.querySelector('.player-sabotage-screen__hint').textContent = 'Reconnexion nécessaire pour continuer...';

  forcerDeconnexionEtRetourAccueil();
}

function forcerDeconnexionEtRetourAccueil() {
  deconnexionBorneFixeEnCours = true;
  setTimeout(async () => {
    try {
      await fetch('/api/logout', { method: 'POST' });
    } catch (err) {
      console.error('[Joueur] Erreur lors de la déconnexion :', err);
    }
    window.location.replace(urlAccueilJoueur());
  }, 2000);
}

socket.on('game:started', () => {
  chargerState();
});

socket.on('game:ended', async (data) => {
  jeuActuel = null;
  if (data && data.resultat) {
    afficherEcranVictoire(data.resultat, data.victors);
    return;
  }
  // Terminaison manuelle sans condition de victoire (bouton Admin "Terminer la
  // partie", hors des 3 déclencheurs) : pas d'écran de victoire, retour direct à l'accueil.
  try {
    await fetch('/api/logout', { method: 'POST' });
  } catch (err) {
    console.error('[Joueur] Erreur lors de la déconnexion de fin de partie :', err);
  }
  window.location.replace(urlAccueilJoueur());
});

/* ============================================
   Initialisation
   ============================================ */
AlertesJeu.init({ bandeauId: 'alertes-bandeau', btnId: 'btn-activer-alertes' });

async function initPlayerPage() {
  if (!(await chargerMoi())) return;
  socket.emit('player:join', { id_joueur: moi.id });
  await chargerState();
  chargementInitialJoueurComplete = true;
  enregistrerEcouteursReprise();
}

initPlayerPage();
