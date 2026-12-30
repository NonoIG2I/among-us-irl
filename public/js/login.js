const socket = io({
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionDelayMax: 5000,
});

/* ============================================
   Conseil / Sabotage / Victoire — visibles même AVANT identification (borne fixe
   déconnectée en fin de Conseil, ou joueur pas encore connecté pendant qu'un Conseil ou
   un Sabotage se déroule ailleurs). Aucune donnée sensible n'est utilisée ici :
   uniquement `en_conseil`/`phase_conseil`/`sabotage_actif` via l'endpoint public
   `/api/jeu/etat-public` et les évènements socket globaux.
   ============================================ */
const councilScreen = document.getElementById('login-council-screen');
const councilAudio = document.getElementById('login-council-audio');
const sabotageScreen = document.getElementById('login-sabotage-screen');
const sabotageAudio = document.getElementById('login-sabotage-audio');
const sabotageCountdownEl = document.getElementById('login-sabotage-countdown');
const victoryScreen = document.getElementById('login-victory-screen');
const victoryImage = document.getElementById('login-victory-image');
const victoryTitle = document.getElementById('login-victory-title');
const victoryAvatars = document.getElementById('login-victory-avatars');
const victoryAudio = document.getElementById('login-victory-audio');

const DUREE_VICTOIRE_MS = 15000;

let etatJeuPublic = null;
let stopDecompteSabotage = null;
let resyncLoginTimer = null;

function planifierResyncEtatPublic() {
  if (resyncLoginTimer) clearTimeout(resyncLoginTimer);
  const jitter = Math.floor(Math.random() * 1500);
  resyncLoginTimer = setTimeout(() => {
    resyncLoginTimer = null;
    chargerEtatJeuInitial();
  }, 800 + jitter);
}

function arreterDecompteSabotage() {
  if (stopDecompteSabotage) {
    stopDecompteSabotage();
    stopDecompteSabotage = null;
  }
}

function demarrerDecompteSabotageLogin() {
  arreterDecompteSabotage();
  if (!etatJeuPublic?.sabotage_actif) return;
  stopDecompteSabotage = demarrerDecompte(
    sabotageCountdownEl,
    () => calculerSecondesRestantes(etatJeuPublic.sabotage_debut_at, etatJeuPublic.duree_sabotage_minutes),
    { label: 'Temps restant :', indicatif: true }
  );
}

function appliquerEtatJeuPublic(data) {
  etatJeuPublic = data;
  if (data.sabotage_debut_at && data.sabotage_actif) {
    demarrerDecompteSabotageLogin();
  } else {
    arreterDecompteSabotage();
    sabotageCountdownEl.hidden = true;
  }
}

function afficherEcranConseil(jouerAudio) {
  councilScreen.hidden = false;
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

function afficherEcranSabotage() {
  sabotageScreen.hidden = false;
  AlertesJeu.jouerAudio(sabotageAudio, { loop: true, type: 'sabotage' });
}

function masquerEcranSabotage() {
  sabotageScreen.hidden = true;
  AlertesJeu.arreterAudio(sabotageAudio);
  arreterDecompteSabotage();
}

function afficherEcranVictoire(resultat, victors) {
  // Masque Conseil et Sabotage : la fin de partie est prioritaire sur tout.
  masquerEcranConseil();
  masquerEcranSabotage();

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
      <img src="/img/avatars/${v.photo || ''}" onerror="this.src='/img/avatars/default_avatar.png'" alt="">
      <span>${String(v.nom ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</span>
    </div>
  `).join('');

  victoryAudio.src = estImposteurs
    ? '/audio/victory_impostors.mp3'
    : estAmoureux
      ? '/audio/victory_crewmates.mp3'
      : '/audio/victory_crewmates.mp3';
  AlertesJeu.jouerAudio(victoryAudio, { type: 'victoire' });

  victoryScreen.hidden = false;

  // Disparaît automatiquement après DUREE_VICTOIRE_MS — la page reste sur le formulaire
  // de connexion (prête pour la prochaine partie), pas de rechargement forcé.
  setTimeout(() => {
    AlertesJeu.arreterAudio(victoryAudio);
    victoryScreen.hidden = true;
  }, DUREE_VICTOIRE_MS);
}

async function chargerEtatJeuInitial() {
  try {
    const response = await fetch('/api/jeu/etat-public');
    const data = await response.json();
    if (!data.success) return;
    if (data.en_conseil) {
      afficherEcranConseil(data.phase_conseil === 'appel');
    }
    if (data.sabotage_actif) {
      afficherEcranSabotage();
    }
    appliquerEtatJeuPublic(data);
  } catch {
    // Pas de connexion au serveur : on laisse le formulaire de connexion visible.
  }
}

chargerEtatJeuInitial();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    planifierResyncEtatPublic();
    AlertesJeu.reprendreSiActif(etatJeuPublic, {
      sabotage: sabotageAudio,
      council: councilAudio,
    });
  }
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) planifierResyncEtatPublic();
});
window.addEventListener('online', () => planifierResyncEtatPublic());
socket.on('connect', () => planifierResyncEtatPublic());

// Échappatoire pour l'Admin : un Conseil ou un Sabotage en cours ne doit jamais
// l'empêcher de se connecter (ex. redémarrage serveur pendant la partie). Purement
// local : ne modifie rien côté serveur, révèle juste le formulaire caché sous l'écran.
document.getElementById('btn-login-council-override').addEventListener('click', () => {
  councilScreen.hidden = true;
  AlertesJeu.arreterAudio(councilAudio);
});

document.getElementById('btn-login-sabotage-override').addEventListener('click', () => {
  sabotageScreen.hidden = true;
});

socket.on('council:called', () => {
  afficherEcranConseil(true);
});

socket.on('council:audio_stopped', () => {
  AlertesJeu.arreterAudio(councilAudio);
});

socket.on('council:ended', () => {
  masquerEcranConseil();
});

socket.on('sabotage:started', (data) => {
  if (data?.sabotage_debut_at) {
    etatJeuPublic = { ...(etatJeuPublic || {}), sabotage_actif: true, sabotage_debut_at: data.sabotage_debut_at };
  }
  afficherEcranSabotage();
  demarrerDecompteSabotageLogin();
});

socket.on('sabotage:ended', () => {
  masquerEcranSabotage();
});

socket.on('game:ended', (data) => {
  if (data && data.resultat) {
    afficherEcranVictoire(data.resultat, data.victors);
  } else {
    // Terminaison manuelle sans victoire : juste masquer les écrans d'alerte.
    masquerEcranConseil();
    masquerEcranSabotage();
  }
});

/* ============================================
   Formulaire de connexion
   ============================================ */
// Postes fixes du lieu : favori / QR code vers /?mode=borne (mémorisé en session au login).
const estBorneFixeLogin = new URLSearchParams(window.location.search).get('mode') === 'borne';

// Retour après scan QR (appareil photo → souvent un autre onglet/navigateur).
const loginNextPath = (() => {
  const next = new URLSearchParams(window.location.search).get('next');
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//')) return null;
  return next;
})();

if (loginNextPath?.startsWith('/reparation/camera/')) {
  const subtitle = document.querySelector('.login-card__subtitle');
  if (subtitle) subtitle.textContent = 'Connecte-toi pour valider le terminal scanné.';
}

document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();

  const errorEl = document.getElementById('login-error');
  const btn = document.getElementById('btn-login');
  const btnText = btn.querySelector('.btn-login__text');
  const btnLoader = btn.querySelector('.btn-login__loader');

  errorEl.hidden = true;
  btn.disabled = true;
  btnText.hidden = true;
  btnLoader.hidden = false;

  await AlertesJeu.debloquer();

  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nom: document.getElementById('nom').value,
        mdp: document.getElementById('mdp').value,
        est_borne_fixe: estBorneFixeLogin,
      }),
    });

    const data = await response.json();

    if (data.success) {
      window.location.replace(loginNextPath || data.redirect);
      return;
    }

    errorEl.textContent = data.message || 'Nom ou mot de passe incorrect.';
    errorEl.hidden = false;
  } catch {
    errorEl.textContent = 'Impossible de contacter le serveur.';
    errorEl.hidden = false;
  } finally {
    btn.disabled = false;
    btnText.hidden = false;
    btnLoader.hidden = true;
  }
});

initPasswordToggles();
AlertesJeu.init({ bandeauId: 'alertes-bandeau', btnId: 'btn-activer-alertes' });
