const socket = io();

const DEFAULT_AVATAR_URL = '/img/avatars/default_avatar.png';
const DUREE_BANNIERE_MS = 6000;
const DUREE_EJECTION_MS = 5000;
const DUREE_VICTOIRE_MS = 20000;
const DUREE_REVEAL_VOTE_MS = 1800;
const DUREE_PAUSE_APRES_TALLY_MS = 2500;

// `partieActuelle.participants[].etat` provient TOUJOURS de `etat_affiche` (jamais
// `etat`) — cf. `jeu.controller.js#construireVueProjecteur`. Le Projecteur ne sait
// donc jamais qu'un joueur est mort avant le prochain Conseil (Phase 2).
let partieActuelle = null;

const projectorWaiting = document.getElementById('projector-waiting');
const projectorStatus = document.getElementById('projector-status');
const projectorContent = document.getElementById('projector-content');
const projectorBanner = document.getElementById('projector-banner');
const playersGrid = document.getElementById('projector-players-grid');

const sabotageScreen = document.getElementById('projector-sabotage-screen');
const sabotageAudio = document.getElementById('projector-sabotage-audio');

const councilScreen = document.getElementById('projector-council-screen');
const councilAudio = document.getElementById('projector-council-audio');

const meetingScreen = document.getElementById('projector-meeting-screen');
const meetingTitle = document.getElementById('projector-meeting-title');
const meetingGrid = document.getElementById('projector-meeting-grid');
const meetingSkip = document.getElementById('projector-meeting-skip');
const meetingSkipVoters = document.getElementById('projector-meeting-skip-voters');

const ejectScreen = document.getElementById('projector-eject-screen');
const ejectPhoto = document.getElementById('projector-eject-photo');
const ejectText = document.getElementById('projector-eject-text');
const ejectAudio = document.getElementById('projector-eject-audio');

const victoryScreen = document.getElementById('projector-victory-screen');
const victoryImage = document.getElementById('projector-victory-image');
const victoryTitle = document.getElementById('projector-victory-title');
const victoryAvatars = document.getElementById('projector-victory-avatars');
const victoryAudio = document.getElementById('projector-victory-audio');

const councilCountdownEl = document.getElementById('projector-council-countdown');
const meetingCountdownEl = document.getElementById('projector-meeting-countdown');
const contentCountdownEl = document.getElementById('projector-content-countdown');
const sabotageCountdownEl = document.getElementById('projector-sabotage-countdown');

let stopDecompteConseil = null;
let stopDecompteMeeting = null;
let stopDecompteContent = null;
let stopDecompteSabotage = null;

function arreterDecompteConseil() {
  if (stopDecompteConseil) { stopDecompteConseil(); stopDecompteConseil = null; }
  if (stopDecompteMeeting) { stopDecompteMeeting(); stopDecompteMeeting = null; }
  if (stopDecompteContent) { stopDecompteContent(); stopDecompteContent = null; }
  councilCountdownEl.hidden = true;
  meetingCountdownEl.hidden = true;
  contentCountdownEl.hidden = true;
}

function arreterDecompteSabotageProjecteur() {
  if (stopDecompteSabotage) { stopDecompteSabotage(); stopDecompteSabotage = null; }
  sabotageCountdownEl.hidden = true;
}

function demarrerDecompteConseilProjecteur(cibleEl) {
  if (!partieActuelle?.conseil_debut_at) return;
  const stopFn = demarrerDecompte(
    cibleEl,
    () => calculerSecondesRestantes(partieActuelle.conseil_debut_at, partieActuelle.duree_conseil_minutes),
    { label: 'Temps restant :', indicatif: true }
  );
  return stopFn;
}

let bannerTimeoutId = null;
let animationVoteRevealEnCours = false;
let votesMeeting = null; // Votes enregistrés après clôture (réaffichage + reconnexion)
let joueursAyantVote = new Set(); // Phase « vote » : joueurs ayant soumis un vote (sans révéler la cible)
const ICONE_I_VOTED = '/images/i-voted.png';
const ICONE_REPORT = '/images/report.png';
const VOTE_AUDIO_SRC = '/audio/vote.mp3';
// Pool de lecteurs : plusieurs votes quasi simultanés = plusieurs sons en parallèle (style Among Us).
const voteAudioPool = Array.from({ length: 6 }, () => {
  const audio = new Audio(VOTE_AUDIO_SRC);
  audio.preload = 'auto';
  return audio;
});

function sleep(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

function estModeMeetingActif(partie) {
  return !!(
    partie
    && partie.en_conseil
    && partie.mode_vote === 'vote'
    && ['revele', 'vote', 'resultat'].includes(partie.phase_conseil)
  );
}

function avatarUrl(photo) {
  const nomFichier = (photo || '').trim();
  return nomFichier ? `/img/avatars/${nomFichier}` : DEFAULT_AVATAR_URL;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function afficherAttente(message) {
  projectorStatus.textContent = message || 'En attente de la partie...';
  projectorWaiting.hidden = false;
  projectorContent.hidden = true;
  councilScreen.hidden = true;
  meetingScreen.hidden = true;
  masquerEcranSabotage();
  victoryScreen.hidden = true;
}

function afficherContenu() {
  projectorWaiting.hidden = true;
  councilScreen.hidden = true;
  meetingScreen.hidden = true;
  masquerEcranSabotage();
  victoryScreen.hidden = true;
  projectorContent.hidden = false;
}

/* ============================================
   Sabotage — grosse alerte rouge clignotante plein écran, masque la barre de
   progression globale ET la grille de joueurs (remplace TOUT `#projector-content`).
   ============================================ */
function afficherEcranSabotage() {
  projectorWaiting.hidden = true;
  projectorContent.hidden = true;
  councilScreen.hidden = true;
  meetingScreen.hidden = true;
  victoryScreen.hidden = true;
  sabotageScreen.hidden = false;
  sabotageAudio.currentTime = 0;
  sabotageAudio.play().catch(() => {});
  arreterDecompteSabotageProjecteur();
  if (partieActuelle?.sabotage_debut_at) {
    stopDecompteSabotage = demarrerDecompte(
      sabotageCountdownEl,
      () => calculerSecondesRestantes(partieActuelle.sabotage_debut_at, partieActuelle.duree_sabotage_minutes),
      { label: 'Temps restant :', indicatif: true }
    );
  }
}

function masquerEcranSabotage() {
  sabotageScreen.hidden = true;
  sabotageAudio.pause();
  sabotageAudio.currentTime = 0;
  arreterDecompteSabotageProjecteur();
}

function afficherBanniere(texte, variante) {
  projectorBanner.textContent = texte;
  projectorBanner.className = `projector-banner projector-banner--${variante}`;
  projectorBanner.hidden = false;

  if (bannerTimeoutId) clearTimeout(bannerTimeoutId);
  bannerTimeoutId = setTimeout(() => {
    projectorBanner.hidden = true;
  }, DUREE_BANNIERE_MS);
}

/* ============================================
   Conseil — Phase 1 (appel) : masque tout, audio en boucle — pas de décompte (temps
   d'arrivée en salle de conseil).
   ============================================ */
function afficherEcranConseil() {
  projectorWaiting.hidden = true;
  projectorContent.hidden = true;
  meetingScreen.hidden = true;
  masquerEcranSabotage();
  victoryScreen.hidden = true;
  councilScreen.hidden = false;
  councilAudio.currentTime = 0;
  councilAudio.play().catch(() => {});
  arreterDecompteConseil();
}

function masquerEcranConseil() {
  councilScreen.hidden = true;
  councilAudio.pause();
  councilAudio.currentTime = 0;
  arreterDecompteConseil();
}

/* ============================================
   Conseil — Mode "vote" : écran blanc type Among Us (grille d'avatars ronds)
   ============================================ */
function afficherEcranMeeting(titre) {
  projectorWaiting.hidden = true;
  projectorContent.hidden = true;
  councilScreen.hidden = true;
  masquerEcranSabotage();
  victoryScreen.hidden = true;
  meetingScreen.hidden = false;
  meetingTitle.textContent = titre || 'Qui est l\'Imposteur ?';
  if (stopDecompteConseil) { stopDecompteConseil(); stopDecompteConseil = null; }
  councilCountdownEl.hidden = true;
  if (stopDecompteMeeting) { stopDecompteMeeting(); stopDecompteMeeting = null; }
  stopDecompteMeeting = demarrerDecompteConseilProjecteur(meetingCountdownEl);
}

function masquerEcranMeeting() {
  meetingScreen.hidden = true;
  votesMeeting = null;
  joueursAyantVote = new Set();
  meetingSkip.hidden = true;
  meetingSkipVoters.innerHTML = '';
  effacerHighlightsMeeting();
  if (stopDecompteMeeting) { stopDecompteMeeting(); stopDecompteMeeting = null; }
  meetingCountdownEl.hidden = true;
}

function synchroniserVotantsEnCours(ids) {
  joueursAyantVote = new Set((ids || []).map(Number));
}

function estPhaseVoteEnCours() {
  return partieActuelle?.phase_conseil === 'vote';
}

function creerBadgeIVoted(animate) {
  const img = document.createElement('img');
  img.className = `projector-meeting-card__i-voted${animate ? ' is-appearing' : ''}`;
  img.src = ICONE_I_VOTED;
  img.alt = 'A voté';
  return img;
}

function afficherBadgeIVoted(idJoueur, animate) {
  if (!estPhaseVoteEnCours()) return;
  const card = meetingGrid.querySelector(`[data-id-joueur="${idJoueur}"]`);
  if (!card) return;
  const wrap = card.querySelector('.projector-meeting-card__avatar-wrap');
  if (!wrap || wrap.querySelector('.projector-meeting-card__i-voted')) return;
  wrap.appendChild(creerBadgeIVoted(animate));
}

function jouerSonVote() {
  const audio = voteAudioPool.find((a) => a.paused || a.ended) || voteAudioPool[0];
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

function nombreColonnesMeeting(nb) {
  if (nb <= 10) return 2;
  if (nb <= 20) return 3;
  return 4;
}

function appliquerColonnesMeeting() {
  const nb = partieActuelle?.participants?.length || 0;
  const cols = nombreColonnesMeeting(nb);
  meetingGrid.className = `projector-meeting-grid projector-meeting-grid--cols-${cols}`;
}

function creerIconeVotant(vote, animate) {
  const img = document.createElement('img');
  img.className = `projector-meeting-voter-icon${animate ? ' is-appearing' : ''}`;
  img.src = avatarUrl(vote.photo_votant);
  img.alt = vote.nom_votant || '';
  img.title = vote.nom_votant || '';
  return img;
}

function grouperVotesParCible(votes) {
  const parCible = new Map();
  const skipVoters = [];
  (votes || []).forEach((vote) => {
    if (vote.id_cible == null) {
      skipVoters.push(vote);
    } else {
      const cle = Number(vote.id_cible);
      if (!parCible.has(cle)) parCible.set(cle, []);
      parCible.get(cle).push(vote);
    }
  });
  return { parCible, skipVoters };
}

function remplirIconesVote(votersContainer, votes, animate) {
  votersContainer.innerHTML = '';
  votes.forEach((vote) => {
    votersContainer.appendChild(creerIconeVotant(vote, animate));
  });
}

function ajouterVoteSurCarte(vote, animate) {
  if (vote.id_cible == null) {
    meetingSkip.hidden = false;
    meetingSkipVoters.appendChild(creerIconeVotant(vote, animate));
    return;
  }
  const votersEl = meetingGrid.querySelector(
    `[data-id-joueur="${vote.id_cible}"] .projector-meeting-card__voters`
  );
  if (votersEl) votersEl.appendChild(creerIconeVotant(vote, animate));
}

function effacerHighlightsMeeting() {
  meetingGrid.querySelectorAll('.projector-meeting-card').forEach((card) => {
    card.classList.remove('is-voter', 'is-target');
  });
}

function highlightMeetingSlot(idJoueur, role) {
  if (idJoueur == null) return;
  const card = meetingGrid.querySelector(`[data-id-joueur="${idJoueur}"]`);
  if (card) card.classList.add(role === 'voter' ? 'is-voter' : 'is-target');
}

function renderMeetingGrid() {
  meetingGrid.innerHTML = '';
  meetingSkip.hidden = true;
  meetingSkipVoters.innerHTML = '';

  if (!partieActuelle?.participants?.length) {
    meetingGrid.innerHTML = '<p class="projector-meeting-card__nom">Aucun participant.</p>';
    return;
  }

  appliquerColonnesMeeting();
  const { parCible, skipVoters } = grouperVotesParCible(votesMeeting);

  partieActuelle.participants.forEach((participant) => {
    const estMort = participant.etat === 'mort';
    const votesRecus = parCible.get(Number(participant.id_joueur)) || [];
    const idAppelant = partieActuelle.conseil_appelant_id != null
      ? Number(partieActuelle.conseil_appelant_id)
      : null;

    const aVote = estPhaseVoteEnCours()
      && !estMort
      && joueursAyantVote.has(Number(participant.id_joueur));

    const estAppelant = idAppelant != null && idAppelant === Number(participant.id_joueur);

    const card = document.createElement('article');
    card.className = `projector-meeting-card${estMort ? ' is-dead' : ''}`;
    card.dataset.idJoueur = participant.id_joueur;

    card.innerHTML = `
      <div class="projector-meeting-card__avatar-wrap">
        <img class="projector-meeting-card__avatar" src="${avatarUrl(participant.photo)}" alt="Avatar de ${escapeHtml(participant.nom)}">
        ${aVote ? `<img class="projector-meeting-card__i-voted" src="${ICONE_I_VOTED}" alt="A voté">` : ''}
      </div>
      <div class="projector-meeting-card__body">
        <p class="projector-meeting-card__nom">${escapeHtml(participant.nom)}</p>
        <div class="projector-meeting-card__voters"></div>
      </div>
      ${estAppelant ? `<img class="projector-meeting-card__report" src="${ICONE_REPORT}" alt="A signalé">` : ''}
    `;

    if (votesMeeting) {
      remplirIconesVote(card.querySelector('.projector-meeting-card__voters'), votesRecus, false);
    }

    meetingGrid.appendChild(card);
  });

  if (votesMeeting && skipVoters.length > 0) {
    meetingSkip.hidden = false;
    remplirIconesVote(meetingSkipVoters, skipVoters, false);
  }
}

function appliquerVueConseilProjecteur() {
  if (!partieActuelle?.en_conseil) return;

  if (partieActuelle.phase_conseil === 'appel') {
    afficherEcranConseil();
    return;
  }

  if (estModeMeetingActif(partieActuelle)) {
    masquerEcranConseil();
    renderMeetingGrid();
    const titres = {
      revele: 'Qui est l\'Imposteur ?',
      vote: 'Vote en cours',
      resultat: 'Résultats du vote',
    };
    afficherEcranMeeting(titres[partieActuelle.phase_conseil] || 'Conseil');
    return;
  }

  masquerEcranConseil();
  masquerEcranMeeting();
  renderAll();
  afficherContenu();
  if (stopDecompteContent) { stopDecompteContent(); stopDecompteContent = null; }
  stopDecompteContent = demarrerDecompteConseilProjecteur(contentCountdownEl);
}

/* ============================================
   Conseil — Phase 3 : animation plein écran d'éjection (~5s). Les éjections
   rapprochées sont mises en file pour ne jamais se chevaucher à l'écran.
   ============================================ */
const fileEjections = [];
let animationEjectionEnCours = false;

function jouerProchaineEjection() {
  if (animationEjectionEnCours || fileEjections.length === 0) return;
  animationEjectionEnCours = true;

  const { nom, photo, texte, sansPhoto } = fileEjections.shift();
  ejectScreen.classList.toggle('is-no-player', !!sansPhoto);

  if (!sansPhoto) {
    ejectPhoto.src = avatarUrl(photo);
    ejectPhoto.alt = nom ? `Photo de ${nom}` : 'Résultat du vote';
  }
  ejectText.textContent = texte || `${(nom || '???').toUpperCase()} A ÉTÉ ÉJECTÉ`;

  ejectScreen.hidden = false;
  ejectAudio.currentTime = 0;
  ejectAudio.play().catch(() => {});

  setTimeout(() => {
    ejectScreen.hidden = true;
    ejectScreen.classList.remove('is-no-player');
    animationEjectionEnCours = false;
    jouerProchaineEjection();
  }, DUREE_EJECTION_MS);
}

function mettreEnFileEjection(nom, photo, options = null) {
  if (typeof options === 'string') {
    fileEjections.push({ nom, photo, texte: options, sansPhoto: false });
  } else {
    fileEjections.push({
      nom,
      photo,
      texte: options?.texte || null,
      sansPhoto: !!options?.sansPhoto,
    });
  }
  jouerProchaineEjection();
}

function mettreEnFileEgalite() {
  mettreEnFileEjection(null, null, {
    texte: 'PERSONNE N\'A ÉTÉ ÉLIMINÉ',
  });
}

/**
 * Révélation séquentielle : chaque vote ajoute une petite icône sur la carte cible
 * (style Among Us), puis éjection éventuelle.
 */
async function jouerRevelationVotes(data) {
  if (animationVoteRevealEnCours) return;
  animationVoteRevealEnCours = true;

  partieActuelle = data.partie;
  partieActuelle.phase_conseil = 'resultat';
  votesMeeting = null;
  joueursAyantVote = new Set();
  masquerEcranConseil();
  renderMeetingGrid();
  afficherEcranMeeting('Résultats du vote');

  const votes = data.votes || [];

  for (const vote of votes) {
    effacerHighlightsMeeting();
    highlightMeetingSlot(vote.id_votant, 'voter');
    if (vote.id_cible != null) highlightMeetingSlot(vote.id_cible, 'target');

    ajouterVoteSurCarte(vote, true);

    await sleep(DUREE_REVEAL_VOTE_MS);
  }

  effacerHighlightsMeeting();
  votesMeeting = votes;

  meetingTitle.textContent = data.ejecte
    ? 'Éjection...'
    : 'Personne n\'a été éliminé';

  await sleep(DUREE_PAUSE_APRES_TALLY_MS);

  if (data.ejecte) {
    const index = partieActuelle.participants.findIndex((p) => p.id_joueur === data.ejecte.id_joueur);
    if (index !== -1) partieActuelle.participants[index].etat = 'mort';
    renderMeetingGrid();
    mettreEnFileEjection(data.ejecte.nom, data.ejecte.photo);
  } else {
    // Égalité : même animation et mélodie qu'une éjection, texte différent.
    mettreEnFileEgalite();
  }
  await sleep(DUREE_EJECTION_MS);

  meetingTitle.textContent = 'Résultats du vote';
  animationVoteRevealEnCours = false;
}

/* ============================================
   Écran de victoire — identique en principe aux téléphones
   ============================================ */
function afficherEcranVictoire(resultat, victors) {
  projectorWaiting.hidden = true;
  projectorContent.hidden = true;
  councilScreen.hidden = true;
  meetingScreen.hidden = true;
  masquerEcranSabotage();
  ejectScreen.hidden = true;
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
  victoryAudio.currentTime = 0;
  victoryAudio.play().catch(() => {});

  setTimeout(() => {
    partieActuelle = null;
    afficherAttente('Partie terminée. En attente de la prochaine partie...');
  }, DUREE_VICTOIRE_MS);
}

/**
 * Barre globale — "FAKE" bar volontairement différente de la vraie condition de
 * victoire (`victoire.service.js`, qui ne compte QUE les missions non-imposteurs au
 * numérateur ET au dénominateur) : ici, le dénominateur compte les missions de TOUS
 * les participants (Imposteurs compris — sinon la barre restait totalement figée
 * pendant que l'Imposteur "travaillait" sur ses propres défis, ce qui est suspect à
 * l'écran), mais SEULES les missions validées par des non-imposteurs comptent au
 * numérateur. Purement visuelle (jamais de chiffres affichés), et NE PEUT structurellement
 * jamais atteindre 100% tant qu'il reste des défis assignés à un Imposteur — la vraie
 * victoire Crewmates est décidée uniquement côté serveur, indépendamment de cet affichage.
 */

/**
 * Grille des joueurs : photo, nom, barre personnelle visuelle. Ne révèle JAMAIS le rôle
 * — la carte d'un Imposteur se remplit exactement comme celle d'un Crewmate (bypass
 * furtif côté serveur). `participant.etat` provient de `etat_affiche` : un mort ne
 * s'affiche grisé qu'à partir du prochain Conseil (Phase 2 — Éteindre l'audio).
 */
function renderPlayersGrid() {
  playersGrid.innerHTML = '';

  if (!partieActuelle.participants.length) {
    playersGrid.innerHTML = '<p class="projector-players-grid__empty">Aucun participant.</p>';
    return;
  }

  partieActuelle.participants.forEach((participant) => {
    const total = participant.total_missions || 0;
    const reussies = participant.missions_reussies || 0;
    const pourcentage = total > 0 ? Math.round((reussies / total) * 100) : 0;
    const estMort = participant.etat === 'mort';

    const card = document.createElement('article');
    card.className = `projector-player-card${estMort ? ' is-dead' : ''}`;
    card.dataset.idJoueur = participant.id_joueur;

    card.innerHTML = `
      <img class="projector-player-card__avatar" src="${avatarUrl(participant.photo)}" alt="Avatar de ${escapeHtml(participant.nom)}">
      <p class="projector-player-card__nom">${escapeHtml(participant.nom)}</p>
      <div class="projector-player-card__bar">
        <div class="projector-player-card__fill" style="width: ${pourcentage}%"></div>
      </div>
      ${estMort ? '<span class="projector-player-card__dead-badge">💀</span>' : ''}
    `;

    playersGrid.appendChild(card);
  });
}

function renderAll() {
  renderPlayersGrid();
}

async function chargerDashboard() {
  try {
    // Endpoint dédié Projecteur : renvoie `etat_affiche`, jamais `etat` (cf.
    // `jeu.controller.js#construireVueProjecteur`) — ne jamais utiliser `/api/jeu/en-cours`
    // ici (réservé au Tableau de bord Admin, qui doit voir les morts en temps réel).
    const res = await fetch('/api/projector/etat-actuel');
    if (!res.ok) {
      afficherAttente();
      return;
    }
    const data = await res.json();
    if (!data.partie) {
      partieActuelle = null;
      afficherAttente();
      return;
    }

    partieActuelle = data.partie;
    synchroniserVotantsEnCours(partieActuelle.votants_ids);
    renderAll();

    if (partieActuelle.sabotage_actif && !partieActuelle.en_conseil) {
      afficherEcranSabotage();
    } else if (partieActuelle.en_conseil) {
      appliquerVueConseilProjecteur();
    } else {
      masquerEcranConseil();
      masquerEcranMeeting();
      afficherContenu();
    }
  } catch (err) {
    console.error('[Projecteur] Erreur de chargement de la partie :', err);
    afficherAttente('Erreur de connexion au serveur...');
  }
}

/* ============================================
   Socket.io — Temps réel
   ============================================ */
socket.on('connect', () => {
  console.log('[Projecteur] Connecté au serveur');
  socket.emit('projector:join', {});
  chargerDashboard();
});

socket.on('game:started', () => {
  chargerDashboard();
});

socket.on('game:ended', (data) => {
  if (data && data.resultat) {
    afficherEcranVictoire(data.resultat, data.victors);
    return;
  }
  partieActuelle = null;
  afficherAttente('Partie terminée. En attente de la prochaine partie...');
});

socket.on('mission:updated', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;

  const participant = partieActuelle.participants.find((p) => p.id_joueur === data.id_joueur);
  if (participant && data.personal) {
    participant.total_missions = data.personal.total;
    participant.missions_reussies = data.personal.reussies;
  }

  renderAll();
});

socket.on('mission:validated:admin', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id || !data.participant) return;

  const index = partieActuelle.participants.findIndex((p) => p.id_joueur === data.id_joueur);
  if (index !== -1) {
    // Le Projecteur ne doit JAMAIS révéler `etat` — on ne recopie que la progression.
    partieActuelle.participants[index].total_missions = data.participant.total_missions;
    partieActuelle.participants[index].missions_reussies = data.participant.missions_reussies;
    renderAll();
  }
});

// Sabotage — grosse alerte rouge plein écran, quel que soit le déclencheur (Imposteur
// ou Admin). Un Conseil en cours reste prioritaire : on met simplement à jour le
// drapeau, l'écran ne changera qu'à la fin du Conseil (cf. `council:ended`).
socket.on('sabotage:started', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;
  partieActuelle.sabotage_actif = true;
  if (data.sabotage_debut_at) partieActuelle.sabotage_debut_at = data.sabotage_debut_at;
  if (partieActuelle.en_conseil) return;
  afficherEcranSabotage();
});

socket.on('sabotage:ended', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;
  partieActuelle.sabotage_actif = false;
  partieActuelle.sabotage_debut_at = null;
  if (partieActuelle.en_conseil) return;
  masquerEcranSabotage();
  afficherContenu();
});

/* --- Conseil — Phase 1/2/3 --- */
socket.on('council:called', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;
  partieActuelle.en_conseil = true;
  partieActuelle.phase_conseil = 'appel';
  partieActuelle.conseil_debut_at = null;
  partieActuelle.conseil_appelant_id = data.id_joueur != null ? Number(data.id_joueur) : null;
  afficherEcranConseil();
});

// Phase 2 : le serveur renvoie directement la vue Projecteur à jour (`etat_affiche`
// synchronisé sur `etat` pour tout le monde) — plus besoin de recharger.
socket.on('council:audio_stopped', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;
  partieActuelle = data.partie;
  appliquerVueConseilProjecteur();
});

socket.on('council:vote_opened', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;
  partieActuelle = data.partie;
  partieActuelle.phase_conseil = 'vote';
  votesMeeting = null;
  synchroniserVotantsEnCours(partieActuelle.votants_ids);
  appliquerVueConseilProjecteur();
});

socket.on('council:player_voted', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;
  if (!estPhaseVoteEnCours()) return;
  const idVotant = Number(data.id_votant);
  const premierVote = !joueursAyantVote.has(idVotant);
  joueursAyantVote.add(idVotant);
  if (premierVote) {
    afficherBadgeIVoted(idVotant, true);
    jouerSonVote();
  }
});

socket.on('council:vote_closed', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;
  jouerRevelationVotes(data);
});

// Éjection manuelle (mode "manuel" uniquement)
socket.on('council:ejection', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;

  const index = partieActuelle.participants.findIndex((p) => p.id_joueur === data.id_joueur);
  if (index !== -1 && data.participant) {
    partieActuelle.participants[index] = { ...data.participant, etat: 'mort' };
    renderAll();
  }

  mettreEnFileEjection(data.nom, data.photo);
});

socket.on('council:ended', (data) => {
  if (!partieActuelle || data.id_jeu !== partieActuelle.id) return;
  partieActuelle.en_conseil = false;
  partieActuelle.phase_conseil = null;
  partieActuelle.conseil_debut_at = null;
  partieActuelle.conseil_appelant_id = null;
  masquerEcranConseil();
  masquerEcranMeeting();
  renderAll();
  if (partieActuelle.sabotage_actif) {
    afficherEcranSabotage();
  } else {
    afficherContenu();
  }
});
