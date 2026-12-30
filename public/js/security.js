const socket = io({
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionDelayMax: 5000,
});

// Mode surveillance admin : caméras brutes, sans masques Conseil/Sabotage/Brouillage.
const MODE_ADMIN_SURVEILLANCE = !!window.SECURITY_SURVEILLANCE_ADMIN;

/* ============================================
   Configuration des caméras — flux WebRTC servis par MediaMTX (cf. mediamtx.yml).
   L'IP du serveur est déduite dynamiquement de l'URL courante (`window.location.hostname`)
   plutôt que codée en dur, pour fonctionner depuis n'importe quel poste du réseau local.
   ============================================ */
const MEDIAMTX_PORT = 8889;
const MEDIAMTX_BASE_URL = `http://${window.location.hostname}:${MEDIAMTX_PORT}`;
const CAMERAS = [
  { id: 'cam1', label: 'Caméra 1' },
  { id: 'cam2', label: 'Caméra 2' },
  { id: 'cam3', label: 'Caméra 3' },
  { id: 'cam4', label: 'Caméra 4 (USB)' },
];

const statusBadge = document.getElementById('security-status');
const camerasGrid = document.getElementById('security-camera-grid');

const councilScreen = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-council-screen');
const councilAudio = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-council-audio');

const sabotageScreen = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-sabotage-screen');
const sabotageAudio = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-sabotage-audio');

const jamOverlay = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-jam-overlay');

const victoryScreen = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-victory-screen');
const victoryImage = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-victory-image');
const victoryTitle = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-victory-title');
const victoryAvatars = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-victory-avatars');
const victoryAudio = MODE_ADMIN_SURVEILLANCE ? null : document.getElementById('security-victory-audio');

const DUREE_VICTOIRE_MS = 20000;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ============================================
   Grille de caméras — chaque carte a un bouton "Allumer/Éteindre" (charge le flux
   WebRTC dans un iframe pointant sur MediaMTX) et un bouton plein écran.
   ============================================ */
function construireCarteCamera(camera) {
  const article = document.createElement('article');
  article.className = 'security-cam';
  article.dataset.idCam = camera.id;

  article.innerHTML = `
    <p class="security-cam__label">${escapeHtml(camera.label)}</p>
    <div class="security-cam__video-wrapper" data-role="wrapper">
      <div class="security-cam__offline" data-role="offline">
        <span class="security-cam__offline-icon">📷</span>
        <span class="security-cam__offline-text">Caméra éteinte</span>
      </div>
      <iframe class="security-cam__iframe" data-role="iframe" allow="fullscreen; autoplay"></iframe>
      <div class="security-cam__controls">
        <button type="button" class="btn-cam-power" data-role="power">Allumer</button>
        <button type="button" class="btn-cam-fullscreen" data-role="fullscreen" title="Plein écran">⛶</button>
      </div>
    </div>
  `;

  return article;
}

function construireGrilleCameras() {
  camerasGrid.innerHTML = '';
  CAMERAS.forEach((camera) => camerasGrid.appendChild(construireCarteCamera(camera)));
}

camerasGrid.addEventListener('click', (event) => {
  const carte = event.target.closest('.security-cam');
  if (!carte) return;
  const idCam = carte.dataset.idCam;
  const wrapper = carte.querySelector('[data-role="wrapper"]');
  const offline = carte.querySelector('[data-role="offline"]');
  const iframe = carte.querySelector('[data-role="iframe"]');

  if (event.target.closest('[data-role="power"]')) {
    window.AlertesJeu?.debloquer();
    const btn = event.target.closest('[data-role="power"]');
    const estActif = btn.classList.contains('is-active');

    if (estActif) {
      iframe.src = '';
      iframe.style.display = 'none';
      offline.style.display = 'flex';
      btn.textContent = 'Allumer';
      btn.classList.remove('is-active');
    } else {
      iframe.src = `${MEDIAMTX_BASE_URL}/${idCam}/`;
      iframe.style.display = 'block';
      offline.style.display = 'none';
      btn.textContent = 'Éteindre';
      btn.classList.add('is-active');
    }
    return;
  }

  if (event.target.closest('[data-role="fullscreen"]')) {
    if (!document.fullscreenElement) {
      wrapper.requestFullscreen().catch((err) => {
        console.error('[Sécurité] Erreur plein écran :', err.message);
      });
    } else {
      document.exitFullscreen();
    }
  }
});

/* ============================================
   Conseil — masque toute la grille de caméras (même principe que les téléphones)
   ============================================ */
function afficherEcranConseil(jouerAudio) {
  if (!councilScreen) return;
  councilScreen.hidden = false;
  if (jouerAudio && councilAudio) {
    AlertesJeu.jouerAudio(councilAudio, { loop: true, type: 'council' });
  } else if (councilAudio) {
    AlertesJeu.arreterAudio(councilAudio);
  }
}

function masquerEcranConseil() {
  if (!councilScreen) return;
  councilScreen.hidden = true;
  if (councilAudio) AlertesJeu.arreterAudio(councilAudio);
}

/* ============================================
   Sabotage classique (`sabotage:started`/`sabotage:ended`) — déclenché par un Imposteur
   ou l'Admin (même mécanique que les téléphones/le Projecteur). Masque toute la grille de
   caméras avec la même alerte rouge clignotante tant que l'Admin n'a pas résolu.
   ============================================ */
function afficherEcranSabotage() {
  if (!sabotageScreen) return;
  sabotageScreen.hidden = false;
  if (sabotageAudio) {
    AlertesJeu.jouerAudio(sabotageAudio, { loop: true, type: 'sabotage' });
  }
}

function masquerEcranSabotage() {
  if (!sabotageScreen) return;
  sabotageScreen.hidden = true;
  if (sabotageAudio) AlertesJeu.arreterAudio(sabotageAudio);
}

/* ============================================
   Brouillage des caméras (`camera:jammed`/`camera:fixed`) — indépendant du Sabotage
   classique. Affiche/masque l'effet "neige TV" plein écran par-dessus la grille.
   ============================================ */
function afficherBrouillage() {
  if (!jamOverlay) return;
  jamOverlay.hidden = false;
}

function masquerBrouillage() {
  if (!jamOverlay) return;
  jamOverlay.hidden = true;
}

/* ============================================
   Écran de fin de partie
   ============================================ */
function afficherEcranVictoire(resultat, victors) {
  if (!victoryScreen) return;
  masquerEcranConseil();
  masquerEcranSabotage();
  masquerBrouillage();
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
      <img src="/img/avatars/${escapeHtml(v.photo || '')}" onerror="this.src='/img/avatars/default_avatar.png'" alt="">
      <span>${escapeHtml(v.nom)}</span>
    </div>
  `).join('');

  victoryAudio.src = estImposteurs
    ? '/audio/victory_impostors.mp3'
    : estAmoureux
      ? '/audio/victory_crewmates.mp3'
      : '/audio/victory_crewmates.mp3';
  AlertesJeu.jouerAudio(victoryAudio, { type: 'victoire' });

  setTimeout(() => {
    AlertesJeu.arreterAudio(victoryAudio);
    victoryScreen.hidden = true;
  }, DUREE_VICTOIRE_MS);
}

/* ============================================
   État initial — restaure l'écran Conseil/Sabotage/Brouillage en cours lors d'une
   reconnexion (rechargement de la page sur le poste fixe), sans jamais dépendre du cache
   navigateur. Réutilise `/api/jeu/etat-public` (même endpoint que la page de connexion) :
   aucune donnée sensible n'est nécessaire ici, uniquement ces 3 états booléens.
   ============================================ */
async function chargerEtatInitial() {
  if (MODE_ADMIN_SURVEILLANCE) return;

  try {
    const res = await fetch('/api/jeu/etat-public');
    const data = await res.json();
    if (!data.success) return;

    etatJeuSecurite = data;

    if (data.en_conseil) {
      afficherEcranConseil(data.phase_conseil === 'appel');
    }
    if (data.sabotage_actif) {
      afficherEcranSabotage();
    }
    if (data.brouillage_cameras) {
      afficherBrouillage();
    }
  } catch (err) {
    console.error('[Sécurité] Erreur de chargement de l\'état initial :', err);
  }
}

let resyncSecuriteTimer = null;
let etatJeuSecurite = null;

function reprendreAlertesSecurite() {
  AlertesJeu.reprendreSiActif(etatJeuSecurite, {
    sabotage: sabotageAudio,
    council: councilAudio,
  });
}

function planifierResyncSecurite() {
  if (MODE_ADMIN_SURVEILLANCE) return;

  if (resyncSecuriteTimer) clearTimeout(resyncSecuriteTimer);
  const jitter = Math.floor(Math.random() * 1500);
  resyncSecuriteTimer = setTimeout(async () => {
    resyncSecuriteTimer = null;
    await chargerEtatInitial();
    if (document.visibilityState === 'visible') {
      reprendreAlertesSecurite();
    }
  }, 800 + jitter);
}

/* ============================================
   Socket.io — Temps réel
   ============================================ */
socket.on('connect', () => {
  console.log('[Sécurité] Connecté au serveur');
  statusBadge.textContent = '🟢 Connecté';
  statusBadge.classList.remove('is-offline');
  planifierResyncSecurite();
});

socket.on('disconnect', () => {
  statusBadge.textContent = '🔴 Déconnecté';
  statusBadge.classList.add('is-offline');
});

if (!MODE_ADMIN_SURVEILLANCE) {
  socket.on('council:called', () => {
    afficherEcranConseil(true);
  });

  socket.on('council:audio_stopped', () => {
    if (councilAudio) AlertesJeu.arreterAudio(councilAudio);
  });

  socket.on('council:ended', () => {
    masquerEcranConseil();
  });

  socket.on('sabotage:started', () => {
    afficherEcranSabotage();
  });

  socket.on('sabotage:ended', () => {
    masquerEcranSabotage();
  });

  socket.on('camera:jammed', () => {
    afficherBrouillage();
  });

  socket.on('camera:fixed', () => {
    masquerBrouillage();
  });

  socket.on('game:ended', (data) => {
    if (data && data.resultat) {
      afficherEcranVictoire(data.resultat, data.victors);
    } else {
      masquerEcranConseil();
      masquerEcranSabotage();
      masquerBrouillage();
    }
  });
}

/* ============================================
   Initialisation
   ============================================ */
construireGrilleCameras();
if (!MODE_ADMIN_SURVEILLANCE) {
  chargerEtatInitial();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') planifierResyncSecurite();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) planifierResyncSecurite();
});
window.addEventListener('online', () => planifierResyncSecurite());
if (window.AlertesJeu) AlertesJeu.init({});
