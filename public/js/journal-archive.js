const adminNameEl = document.getElementById('admin-name');
const journalStatusEl = document.getElementById('journal-status');
const journalPartieMetaEl = document.getElementById('journal-partie-meta');
const journalFeedEl = document.getElementById('journal-feed');
const logoutBtn = document.getElementById('btn-logout');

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

const LABELS_RESULTAT = {
  crewmates: 'Victoire Crewmates',
  imposteurs: 'Victoire Imposteurs',
  amoureux: 'Victoire Amoureux',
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

function formaterDatePartie(datePartie) {
  if (!datePartie) return '';
  const date = new Date(datePartie);
  if (Number.isNaN(date.getTime())) return String(datePartie);
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatPartieLabel(partie) {
  const base = `#${partie.id}`;
  return partie.nom ? `${base} — ${partie.nom}` : base;
}

function extraireIdPartie() {
  const match = window.location.pathname.match(/\/admin\/journal\/(\d+)/);
  return match ? Number(match[1]) : null;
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

function afficherEntrees(entrees) {
  journalFeedEl.innerHTML = '';
  if (!entrees.length) {
    journalFeedEl.innerHTML = '<p class="journal-feed__empty">Aucune entrée enregistrée pour cette partie.</p>';
    return;
  }
  entrees.forEach((entree) => journalFeedEl.appendChild(creerLigneJournal(entree)));
}

async function chargerProfilAdmin() {
  try {
    const res = await fetch('/api/me');
    if (!res.ok) return;
    const data = await res.json();
    if (data.joueur?.nom) adminNameEl.textContent = data.joueur.nom;
  } catch (err) {
    console.error('[Journal archivé] Erreur profil admin :', err);
  }
}

async function chargerJournalArchive() {
  const idPartie = extraireIdPartie();
  if (!idPartie) {
    journalStatusEl.textContent = 'Identifiant de partie invalide.';
    journalFeedEl.innerHTML = '<p class="journal-feed__empty">URL invalide.</p>';
    return;
  }

  journalStatusEl.textContent = 'Chargement...';
  try {
    const res = await fetch(`/api/jeu/${idPartie}/journal`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      journalStatusEl.textContent = data.message || 'Erreur de chargement.';
      journalFeedEl.innerHTML = '<p class="journal-feed__empty">Impossible de charger le journal.</p>';
      return;
    }

    const libelle = formatPartieLabel(data.partie || { id: idPartie });
    journalStatusEl.textContent = `${libelle} — ${data.entrees.length} entrée(s)`;

    const resultat = data.partie?.resultat
      ? (LABELS_RESULTAT[data.partie.resultat] || data.partie.resultat)
      : 'Résultat non enregistré';
    journalPartieMetaEl.hidden = false;
    journalPartieMetaEl.textContent = `Jouée le ${formaterDatePartie(data.partie?.date_partie)} — ${resultat}`;

    afficherEntrees(data.entrees || []);
  } catch (err) {
    console.error('[Journal archivé] Erreur chargement :', err);
    journalStatusEl.textContent = 'Erreur réseau.';
  }
}

logoutBtn.addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  window.location.href = '/';
});

chargerProfilAdmin();
chargerJournalArchive();
