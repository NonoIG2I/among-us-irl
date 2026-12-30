const socket = io();

const adminNameEl = document.getElementById('admin-name');
const journalStatusEl = document.getElementById('journal-status');
const journalFeedEl = document.getElementById('journal-feed');
const autoscrollCheckbox = document.getElementById('journal-autoscroll');
const clearViewBtn = document.getElementById('journal-clear-view');
const logoutBtn = document.getElementById('btn-logout');

let idJeuActuel = null;
const entreesVues = new Set();

const LABELS_CATEGORIE = {
  mort: '💀 Mort',
  conseil: '📢 Conseil',
  vote: '🗳️ Vote',
  sabotage: '🚨 Sabotage',
  mission: '✅ Mission',
  cameras: '📡 Caméras',
  admin: '⚙️ Admin',
  partie: '🎮 Partie',
  role: '🎭 Rôle',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formaterHeure(heure) {
  if (!heure) return '';
  const date = new Date(heure);
  if (Number.isNaN(date.getTime())) return String(heure);
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function creerLigneJournal(entree) {
  const article = document.createElement('article');
  article.className = `journal-entry journal-entry--${entree.categorie || 'partie'}`;
  article.dataset.id = entree.id;

  const categorie = LABELS_CATEGORIE[entree.categorie] || entree.categorie;
  article.innerHTML = `
    <div class="journal-entry__meta">
      <span class="journal-entry__categorie">${escapeHtml(categorie)}</span>
      <time class="journal-entry__heure">${escapeHtml(formaterHeure(entree.heure))}</time>
    </div>
    <p class="journal-entry__message">${escapeHtml(entree.message)}</p>
  `;
  return article;
}

function retirerMessageVide() {
  const empty = journalFeedEl.querySelector('.journal-feed__empty');
  if (empty) empty.remove();
}

function ajouterEntree(entree, { prepend = true } = {}) {
  if (!entree || entreesVues.has(entree.id)) return;
  entreesVues.add(entree.id);
  retirerMessageVide();

  const ligne = creerLigneJournal(entree);
  if (prepend) {
    journalFeedEl.prepend(ligne);
  } else {
    journalFeedEl.appendChild(ligne);
  }

  if (autoscrollCheckbox.checked && prepend) {
    journalFeedEl.scrollTop = 0;
  }
}

function afficherEntrees(entrees) {
  journalFeedEl.innerHTML = '';
  entreesVues.clear();
  if (!entrees.length) {
    journalFeedEl.innerHTML = '<p class="journal-feed__empty">Aucune entrée pour l\'instant.</p>';
    return;
  }
  entrees.forEach((entree) => ajouterEntree(entree, { prepend: true }));
}

async function chargerProfilAdmin() {
  try {
    const res = await fetch('/api/me');
    if (!res.ok) return;
    const data = await res.json();
    if (data.joueur?.nom) adminNameEl.textContent = data.joueur.nom;
  } catch (err) {
    console.error('[Journal] Erreur profil admin :', err);
  }
}

async function chargerJournal() {
  journalStatusEl.textContent = 'Chargement...';
  try {
    const res = await fetch('/api/jeu/journal');
    if (!res.ok) {
      journalStatusEl.textContent = 'Erreur de chargement.';
      return;
    }
    const data = await res.json();
    idJeuActuel = data.id_jeu;
    if (!idJeuActuel) {
      journalStatusEl.textContent = 'Aucune partie en cours.';
      afficherEntrees([]);
      return;
    }
    journalStatusEl.textContent = `Partie #${idJeuActuel} — ${data.entrees.length} entrée(s)`;
    afficherEntrees(data.entrees || []);
  } catch (err) {
    console.error('[Journal] Erreur chargement journal :', err);
    journalStatusEl.textContent = 'Erreur réseau.';
  }
}

clearViewBtn.addEventListener('click', () => {
  journalFeedEl.innerHTML = '<p class="journal-feed__empty">Affichage effacé — les nouvelles entrées apparaîtront ici.</p>';
  entreesVues.clear();
});

logoutBtn.addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  window.location.href = '/';
});

socket.on('connect', () => {
  socket.emit('journal:join', {});
  chargerJournal();
});

socket.on('journal:entry', (entree) => {
  if (idJeuActuel && entree.id_jeu !== idJeuActuel) return;
  if (!idJeuActuel) idJeuActuel = entree.id_jeu;
  ajouterEntree(entree, { prepend: true });
  journalStatusEl.textContent = `Partie #${idJeuActuel} — mise à jour en direct`;
});

socket.on('game:started', () => {
  chargerJournal();
});

socket.on('game:ended', () => {
  journalStatusEl.textContent = 'Partie terminée.';
});

chargerProfilAdmin();
