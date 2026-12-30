const socket = io();

const DEFAULT_AVATAR_URL = '/img/avatars/default_avatar.png';

async function initAdminPage() {
  const res = await fetch('/api/me');
  if (!res.ok) {
    window.location.replace('/');
    return;
  }

  const data = await res.json();
  document.getElementById('admin-name').textContent = data.joueur.nom;
}

document.getElementById('btn-logout')?.addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  window.location.replace('/');
});

socket.on('connect', () => {
  console.log('[Admin] Connecté au serveur');
  // Room dédiée `room:admin` : nécessaire pour recevoir `player:eliminated` (Kill
  // Imposteur ou élimination manuelle hors Conseil), ciblé et jamais diffusé au
  // Projecteur ni aux autres joueurs (cf. Refonte de l'affichage des morts).
  socket.emit('admin:join', {});
});

/* ============================================
   Onglets
   ============================================ */
const tabButtons = document.querySelectorAll('.admin-tab');
const panels = document.querySelectorAll('.admin-panel');

// Onglets verrouillés pendant une partie en cours (pour éviter de supprimer des joueurs
// ou des missions par inadvertance durant le jeu).
const TABS_VERROUILLEE_EN_COURS = ['joueurs', 'missions'];

function activerTab(tabId) {
  tabButtons.forEach((b) => {
    const estCible = b.dataset.tab === tabId;
    b.classList.toggle('is-active', estCible);
    b.setAttribute('aria-selected', estCible ? 'true' : 'false');
  });
  panels.forEach((panel) => {
    panel.classList.toggle('is-active', panel.id === `panel-${tabId}`);
  });
}

function verrouillerTabsPartie() {
  tabButtons.forEach((btn) => {
    if (TABS_VERROUILLEE_EN_COURS.includes(btn.dataset.tab)) {
      btn.classList.add('is-locked');
      btn.disabled = true;
      btn.title = 'Indisponible pendant une partie en cours';
    }
  });
  // Si l'onglet actif est verrouillé, basculer sur "Lancer Partie"
  const tabActive = document.querySelector('.admin-tab.is-active');
  if (tabActive && TABS_VERROUILLEE_EN_COURS.includes(tabActive.dataset.tab)) {
    activerTab('partie');
  }
}

function deverrouillerTabsPartie() {
  tabButtons.forEach((btn) => {
    if (TABS_VERROUILLEE_EN_COURS.includes(btn.dataset.tab)) {
      btn.classList.remove('is-locked');
      btn.disabled = false;
      btn.title = '';
    }
  });
}

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.disabled) return;
    activerTab(btn.dataset.tab);
    if (btn.dataset.tab === 'historique') chargerHistorique();
  });
});

/* ============================================
   Gestion des Joueurs — CRUD
   ============================================ */
const playersGrid = document.getElementById('players-grid');
const playerForm = document.getElementById('player-form');
const playerFormTitle = document.getElementById('player-form-title');
const playerFormSubmit = document.getElementById('player-form-submit');
const playerFormCancel = document.getElementById('player-form-cancel');
const playerIdInput = document.getElementById('player-id');
const playerNomInput = document.getElementById('player-nom');
const playerMdpInput = document.getElementById('player-mdp');
const playerPhotoInput = document.getElementById('player-photo');
const dropzone = document.getElementById('dropzone');
const dropzonePreview = document.getElementById('dropzone-preview');

let selectedPhotoFile = null;

function avatarUrl(photo) {
  const nomFichier = (photo || '').trim();
  return nomFichier ? `/img/avatars/${nomFichier}` : DEFAULT_AVATAR_URL;
}

function renderPlayers(joueurs) {
  playersGrid.innerHTML = '';

  if (!joueurs.length) {
    playersGrid.innerHTML = '<p class="players-grid__empty">Aucun joueur pour le moment.</p>';
    return;
  }

  joueurs.forEach((joueur) => {
    const card = document.createElement('article');
    card.className = 'player-card';
    card.dataset.id = joueur.id;

    card.innerHTML = `
      ${joueur.Admin ? '<span class="player-card__badge-admin">Admin</span>' : ''}
      <img class="player-card__avatar" src="${avatarUrl(joueur.photo)}" alt="Avatar de ${joueur.nom}">
      <p class="player-card__nom">${joueur.nom}</p>
      <p class="player-card__mdp">${joueur.mdp}</p>
      <div class="player-card__actions">
        <button type="button" class="btn-edit" data-action="edit">Modifier</button>
        <button type="button" class="btn-delete" data-action="delete">Supprimer</button>
      </div>
    `;

    playersGrid.appendChild(card);
  });
}

async function loadPlayers() {
  try {
    const res = await fetch('/api/joueurs');
    if (!res.ok) return;
    const data = await res.json();
    renderPlayers(data.joueurs || []);
  } catch (err) {
    console.error('[Admin] Erreur de chargement des joueurs :', err);
  }
}

function resetPlayerForm() {
  playerForm.reset();
  playerIdInput.value = '';
  selectedPhotoFile = null;
  dropzonePreview.src = DEFAULT_AVATAR_URL;
  playerFormTitle.textContent = 'Ajouter un joueur';
  playerFormSubmit.textContent = 'Ajouter';
  playerFormCancel.hidden = true;
}

function fillPlayerForm(joueur) {
  playerIdInput.value = joueur.id;
  playerNomInput.value = joueur.nom;
  playerMdpInput.value = joueur.mdp;
  selectedPhotoFile = null;
  dropzonePreview.src = avatarUrl(joueur.photo);
  playerFormTitle.textContent = `Modifier ${joueur.nom}`;
  playerFormSubmit.textContent = 'Enregistrer';
  playerFormCancel.hidden = false;
  playerForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

playersGrid.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const card = button.closest('.player-card');
  const id = card.dataset.id;

  if (button.dataset.action === 'edit') {
    const res = await fetch('/api/joueurs');
    const data = await res.json();
    const joueur = (data.joueurs || []).find((j) => String(j.id) === id);
    if (joueur) fillPlayerForm(joueur);
    return;
  }

  if (button.dataset.action === 'delete') {
    const nom = card.querySelector('.player-card__nom').textContent;
    if (!window.confirm(`Supprimer le joueur "${nom}" ?`)) return;

    const res = await fetch(`/api/joueurs/${id}`, { method: 'DELETE' });
    if (res.ok) {
      loadPlayers();
      if (playerIdInput.value === id) resetPlayerForm();
    } else {
      window.alert('Erreur lors de la suppression du joueur.');
    }
  }
});

playerFormCancel.addEventListener('click', () => {
  resetPlayerForm();
});

playerForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const id = playerIdInput.value;
  const formData = new FormData();
  formData.append('nom', playerNomInput.value.trim());
  formData.append('mdp', playerMdpInput.value);
  if (selectedPhotoFile) {
    formData.append('photo', selectedPhotoFile);
  }

  const url = id ? `/api/joueurs/${id}` : '/api/joueurs';
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, { method, body: formData });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      window.alert(data.message || 'Erreur lors de l\'enregistrement du joueur.');
      return;
    }
    resetPlayerForm();
    loadPlayers();
  } catch (err) {
    console.error('[Admin] Erreur de sauvegarde du joueur :', err);
    window.alert('Erreur réseau lors de l\'enregistrement du joueur.');
  }
});

/* --- Zone Drag & Drop --- */
function handleSelectedFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  playerPhotoInput.value = ''; // permet de re-choisir le même fichier plus tard

  const reader = new FileReader();
  reader.onload = () => {
    ouvrirCropper(reader.result);
  };
  reader.readAsDataURL(file);
}

dropzone.addEventListener('click', () => playerPhotoInput.click());

playerPhotoInput.addEventListener('change', () => {
  handleSelectedFile(playerPhotoInput.files[0]);
});

['dragenter', 'dragover'].forEach((eventName) => {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add('is-dragover');
  });
});

['dragleave', 'dragend', 'drop'].forEach((eventName) => {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove('is-dragover');
  });
});

dropzone.addEventListener('drop', (event) => {
  const file = event.dataTransfer.files[0];
  handleSelectedFile(file);
});

/* ============================================
   Recadrage de l'avatar — s'ouvre juste après le glisser-déposer/choix d'un fichier.
   Le cercle de prévisualisation (`.avatar-cropper-viewport`) montre EXACTEMENT ce qui
   sera gardé (mêmes règles CSS `object-fit: cover` + `border-radius: 50%` que partout
   ailleurs dans le jeu) : l'animateur glisse l'image pour la repositionner et zoome au
   besoin, avant de valider — plus de recadrage automatique surprise qui coupe un visage.
   ============================================ */
const AVATAR_CROPPER_OUTPUT_SIZE = 400; // px — export carré, la qualité ne dépend pas de la taille du cercle affiché
const cropperOverlay = document.getElementById('avatar-cropper-overlay');
const cropperViewport = document.getElementById('avatar-cropper-viewport');
const cropperImage = document.getElementById('avatar-cropper-image');
const cropperZoomInput = document.getElementById('avatar-cropper-zoom-input');
const cropperCancelBtn = document.getElementById('avatar-cropper-cancel');
const cropperConfirmBtn = document.getElementById('avatar-cropper-confirm');

// État courant du recadrage (tant que la modale est ouverte) : dimensions de base de
// l'image affichée (équivalent `object-fit: cover` pour le cercle), décalage (glissé à la
// souris/au doigt) et zoom — tout en pixels CSS du cercle de prévisualisation.
let cropperState = null;
let cropperDrag = null;

function appliquerTransformCropper() {
  cropperViewport.style.setProperty('--cropper-tx', `${cropperState.tx}px`);
  cropperViewport.style.setProperty('--cropper-ty', `${cropperState.ty}px`);
  cropperViewport.style.setProperty('--cropper-scale', cropperState.scale);
}

// Empêche de glisser l'image assez loin pour laisser un vide dans le cercle.
function clamperOffsetsCropper() {
  const taille = cropperViewport.clientWidth;
  const largeurAffichee = cropperState.baseWidth * cropperState.scale;
  const hauteurAffichee = cropperState.baseHeight * cropperState.scale;
  const maxTx = Math.max(0, (largeurAffichee - taille) / 2);
  const maxTy = Math.max(0, (hauteurAffichee - taille) / 2);
  cropperState.tx = Math.min(maxTx, Math.max(-maxTx, cropperState.tx));
  cropperState.ty = Math.min(maxTy, Math.max(-maxTy, cropperState.ty));
}

function ouvrirCropper(dataUrl) {
  cropperOverlay.hidden = false;
  cropperImage.src = dataUrl;
  cropperImage.onload = () => {
    const taille = cropperViewport.clientWidth;
    // Le plus petit côté de l'image couvre le cercle (même logique que `object-fit: cover`).
    const facteurCouverture = Math.max(taille / cropperImage.naturalWidth, taille / cropperImage.naturalHeight);
    cropperState = {
      baseWidth: cropperImage.naturalWidth * facteurCouverture,
      baseHeight: cropperImage.naturalHeight * facteurCouverture,
      tx: 0,
      ty: 0,
      scale: 1,
    };
    cropperImage.style.width = `${cropperState.baseWidth}px`;
    cropperImage.style.height = `${cropperState.baseHeight}px`;
    cropperZoomInput.value = 100;
    appliquerTransformCropper();
  };
}

function fermerCropper() {
  cropperOverlay.hidden = true;
  cropperImage.src = '';
  cropperState = null;
  cropperDrag = null;
}

cropperZoomInput.addEventListener('input', () => {
  if (!cropperState) return;
  cropperState.scale = Number(cropperZoomInput.value) / 100;
  clamperOffsetsCropper();
  appliquerTransformCropper();
});

cropperViewport.addEventListener('pointerdown', (event) => {
  if (!cropperState) return;
  cropperDrag = { startX: event.clientX, startY: event.clientY, startTx: cropperState.tx, startTy: cropperState.ty };
  cropperViewport.classList.add('is-dragging');
  cropperViewport.setPointerCapture(event.pointerId);
});

cropperViewport.addEventListener('pointermove', (event) => {
  if (!cropperDrag || !cropperState) return;
  cropperState.tx = cropperDrag.startTx + (event.clientX - cropperDrag.startX);
  cropperState.ty = cropperDrag.startTy + (event.clientY - cropperDrag.startY);
  clamperOffsetsCropper();
  appliquerTransformCropper();
});

['pointerup', 'pointercancel', 'pointerleave'].forEach((eventName) => {
  cropperViewport.addEventListener(eventName, () => {
    cropperDrag = null;
    cropperViewport.classList.remove('is-dragging');
  });
});

cropperCancelBtn.addEventListener('click', () => {
  fermerCropper();
});

cropperConfirmBtn.addEventListener('click', () => {
  if (!cropperState) return;

  const taille = cropperViewport.clientWidth;
  const facteurExport = AVATAR_CROPPER_OUTPUT_SIZE / taille;

  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_CROPPER_OUTPUT_SIZE;
  canvas.height = AVATAR_CROPPER_OUTPUT_SIZE;
  const ctx = canvas.getContext('2d');

  const largeurExportee = cropperState.baseWidth * cropperState.scale * facteurExport;
  const hauteurExportee = cropperState.baseHeight * cropperState.scale * facteurExport;
  const centreX = AVATAR_CROPPER_OUTPUT_SIZE / 2 + cropperState.tx * facteurExport;
  const centreY = AVATAR_CROPPER_OUTPUT_SIZE / 2 + cropperState.ty * facteurExport;

  ctx.drawImage(
    cropperImage,
    centreX - largeurExportee / 2,
    centreY - hauteurExportee / 2,
    largeurExportee,
    hauteurExportee
  );

  canvas.toBlob((blob) => {
    if (!blob) return;
    selectedPhotoFile = new File([blob], 'avatar.png', { type: 'image/png' });
    dropzonePreview.src = canvas.toDataURL('image/png');
    fermerCropper();
  }, 'image/png');
});

/* ============================================
   Gestion des Missions — CRUD
   ============================================ */
const MISSION_TYPE_LABELS = {
  question_reponse: 'Question / Réponse',
  qcm: 'QCM',
  multi_reponses: 'Multi-réponses',
  validation_admin: 'Validation Admin',
};

const missionsGrid = document.getElementById('missions-grid');
const missionForm = document.getElementById('mission-form');
const missionFormTitle = document.getElementById('mission-form-title');
const missionFormSubmit = document.getElementById('mission-form-submit');
const missionFormCancel = document.getElementById('mission-form-cancel');
const missionIdInput = document.getElementById('mission-id');
const missionTitreInput = document.getElementById('mission-titre');
const missionTypeSelect = document.getElementById('mission-type');
const missionConsigneInput = document.getElementById('mission-consigne');
const missionPhotoInput = document.getElementById('mission-photo');
const missionDropzone = document.getElementById('mission-dropzone');
const missionDropzonePreview = document.getElementById('mission-dropzone-preview');
const missionDropzoneText = document.getElementById('mission-dropzone-text');
const missionRemoveImageBtn = document.getElementById('mission-remove-image');
const missionReponseSimpleInput = document.getElementById('mission-reponse-simple');
const qcmOptionsContainer = document.getElementById('qcm-options');
const qcmAddOptionBtn = document.getElementById('qcm-add-option');
const multiElementsContainer = document.getElementById('multi-elements');
const multiAddElementBtn = document.getElementById('multi-add-element');
const missionTypeBlocks = document.querySelectorAll('.mission-type-block');

let selectedMissionImageFile = null;
let removeMissionImageRequested = false;
let qcmOptionUid = 0;
let multiElementUid = 0;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function missionTypeLabel(type) {
  return MISSION_TYPE_LABELS[type] || type;
}

function showMissionTypeBlock(type) {
  missionTypeBlocks.forEach((block) => {
    block.classList.toggle('is-active', block.dataset.typeBlock === type);
  });
}

missionTypeSelect.addEventListener('change', () => {
  showMissionTypeBlock(missionTypeSelect.value);
});

/* --- Lignes dynamiques QCM --- */
function createQcmOptionRow(texte = '', checked = false) {
  qcmOptionUid += 1;
  const row = document.createElement('div');
  row.className = 'qcm-option-row';
  row.dataset.uid = qcmOptionUid;
  row.innerHTML = `
    <input type="radio" name="qcm-correct" value="${qcmOptionUid}" title="Marquer comme bonne réponse" ${checked ? 'checked' : ''}>
    <input type="text" class="qcm-option-texte" placeholder="Texte de l'option" value="${escapeHtml(texte)}">
    <button type="button" class="btn-remove-row" data-action="remove-qcm-option" title="Supprimer l'option">✕</button>
  `;
  return row;
}

function addQcmOptionRow(texte = '', checked = false) {
  qcmOptionsContainer.appendChild(createQcmOptionRow(texte, checked));
}

function ensureMinimumQcmOptions() {
  if (!qcmOptionsContainer.children.length) {
    addQcmOptionRow('', true);
    addQcmOptionRow('', false);
  }
}

qcmAddOptionBtn.addEventListener('click', () => addQcmOptionRow());

qcmOptionsContainer.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action="remove-qcm-option"]');
  if (!button) return;
  button.closest('.qcm-option-row')?.remove();
});

/* --- Lignes dynamiques Multi-réponses --- */
function createMultiElementRow(label = '', reponseAttendue = '') {
  multiElementUid += 1;
  const row = document.createElement('div');
  row.className = 'multi-element-row';
  row.dataset.uid = multiElementUid;
  row.innerHTML = `
    <input type="text" class="multi-element-label" placeholder="Consigne de l'élément (ex. Combien de Batman ?)" value="${escapeHtml(label)}">
    <input type="text" class="multi-element-reponse" placeholder="Réponse attendue" value="${escapeHtml(reponseAttendue)}">
    <button type="button" class="btn-remove-row" data-action="remove-multi-element" title="Supprimer l'élément">✕</button>
  `;
  return row;
}

function addMultiElementRow(label = '', reponseAttendue = '') {
  multiElementsContainer.appendChild(createMultiElementRow(label, reponseAttendue));
}

function ensureMinimumMultiElements() {
  if (!multiElementsContainer.children.length) {
    addMultiElementRow();
  }
}

multiAddElementBtn.addEventListener('click', () => addMultiElementRow());

multiElementsContainer.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action="remove-multi-element"]');
  if (!button) return;
  button.closest('.multi-element-row')?.remove();
});

/* --- Grille des missions --- */
function renderMissions(missions) {
  missionsGrid.innerHTML = '';

  if (!missions.length) {
    missionsGrid.innerHTML = '<p class="missions-grid__empty">Aucune mission pour le moment.</p>';
    return;
  }

  missions.forEach((mission) => {
    const donnees = mission.donnees || {};
    const image = donnees.image_globale;

    const card = document.createElement('article');
    card.className = 'mission-card';
    card.dataset.id = mission.id;

    card.innerHTML = `
      <span class="mission-card__badge-type">${escapeHtml(missionTypeLabel(mission.type_mission))}</span>
      ${
        image
          ? `<img class="mission-card__thumb" src="${escapeHtml(image)}" alt="Image de ${escapeHtml(mission.titre)}">`
          : '<div class="mission-card__thumb mission-card__thumb--empty">Pas d\'image</div>'
      }
      <p class="mission-card__titre">${escapeHtml(mission.titre)}</p>
      <p class="mission-card__consigne">${escapeHtml(donnees.consigne || '')}</p>
      <div class="mission-card__actions">
        <button type="button" class="btn-edit" data-action="edit">Modifier</button>
        <button type="button" class="btn-delete" data-action="delete">Supprimer</button>
      </div>
    `;

    missionsGrid.appendChild(card);
  });
}

async function loadMissions() {
  try {
    const res = await fetch('/api/missions');
    if (!res.ok) return;
    const data = await res.json();
    renderMissions(data.missions || []);
  } catch (err) {
    console.error('[Admin] Erreur de chargement des missions :', err);
  }
}

/* --- Image (Drag & Drop) --- */
function resetMissionImage() {
  selectedMissionImageFile = null;
  removeMissionImageRequested = false;
  missionDropzonePreview.hidden = true;
  missionDropzonePreview.src = '';
  missionDropzoneText.hidden = false;
  missionRemoveImageBtn.hidden = true;
}

function setMissionImagePreview(src) {
  missionDropzonePreview.src = src;
  missionDropzonePreview.hidden = false;
  missionDropzoneText.hidden = true;
  missionRemoveImageBtn.hidden = false;
}

function handleSelectedMissionFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  selectedMissionImageFile = file;
  removeMissionImageRequested = false;

  const reader = new FileReader();
  reader.onload = () => setMissionImagePreview(reader.result);
  reader.readAsDataURL(file);
}

missionDropzone.addEventListener('click', () => missionPhotoInput.click());

missionPhotoInput.addEventListener('change', () => {
  handleSelectedMissionFile(missionPhotoInput.files[0]);
});

['dragenter', 'dragover'].forEach((eventName) => {
  missionDropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    missionDropzone.classList.add('is-dragover');
  });
});

['dragleave', 'dragend', 'drop'].forEach((eventName) => {
  missionDropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    missionDropzone.classList.remove('is-dragover');
  });
});

missionDropzone.addEventListener('drop', (event) => {
  handleSelectedMissionFile(event.dataTransfer.files[0]);
});

missionRemoveImageBtn.addEventListener('click', () => {
  selectedMissionImageFile = null;
  removeMissionImageRequested = true;
  missionPhotoInput.value = '';
  resetMissionImage();
});

/* --- Formulaire ajout / modification --- */
function resetMissionForm() {
  missionForm.reset();
  missionIdInput.value = '';
  resetMissionImage();

  qcmOptionsContainer.innerHTML = '';
  multiElementsContainer.innerHTML = '';
  ensureMinimumQcmOptions();
  ensureMinimumMultiElements();

  showMissionTypeBlock(missionTypeSelect.value);
  missionFormTitle.textContent = 'Ajouter une mission';
  missionFormSubmit.textContent = 'Ajouter';
  missionFormCancel.hidden = true;
}

function fillMissionForm(mission) {
  const donnees = mission.donnees || {};

  missionIdInput.value = mission.id;
  missionTitreInput.value = mission.titre;
  missionTypeSelect.value = mission.type_mission;
  missionConsigneInput.value = donnees.consigne || '';
  showMissionTypeBlock(mission.type_mission);

  resetMissionImage();
  if (donnees.image_globale) {
    setMissionImagePreview(donnees.image_globale);
  }

  missionReponseSimpleInput.value = '';
  qcmOptionsContainer.innerHTML = '';
  multiElementsContainer.innerHTML = '';

  if (mission.type_mission === 'question_reponse') {
    missionReponseSimpleInput.value = donnees.reponse_attendue || '';
  } else if (mission.type_mission === 'qcm') {
    (donnees.options || []).forEach((option) => {
      addQcmOptionRow(option.texte, option.id === donnees.reponse_attendue);
    });
    ensureMinimumQcmOptions();
  } else if (mission.type_mission === 'multi_reponses') {
    (donnees.elements || []).forEach((element) => {
      addMultiElementRow(element.label, element.reponse_attendue);
    });
    ensureMinimumMultiElements();
  }
  // validation_admin : rien à pré-remplir, la validation est accordée manuellement.

  missionFormTitle.textContent = `Modifier « ${mission.titre} »`;
  missionFormSubmit.textContent = 'Enregistrer';
  missionFormCancel.hidden = false;
  missionForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

missionsGrid.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const card = button.closest('.mission-card');
  const id = card.dataset.id;

  if (button.dataset.action === 'edit') {
    const res = await fetch('/api/missions');
    const data = await res.json();
    const mission = (data.missions || []).find((m) => String(m.id) === id);
    if (mission) fillMissionForm(mission);
    return;
  }

  if (button.dataset.action === 'delete') {
    const titre = card.querySelector('.mission-card__titre').textContent;
    if (!window.confirm(`Supprimer la mission "${titre}" ?`)) return;

    const res = await fetch(`/api/missions/${id}`, { method: 'DELETE' });
    if (res.ok) {
      loadMissions();
      if (missionIdInput.value === id) resetMissionForm();
    } else {
      window.alert('Erreur lors de la suppression de la mission.');
    }
  }
});

missionFormCancel.addEventListener('click', () => {
  resetMissionForm();
});

function buildQcmPayload() {
  const rows = [...qcmOptionsContainer.querySelectorAll('.qcm-option-row')];
  const options = [];
  let reponseAttendue = '';

  rows.forEach((row, index) => {
    const lettre = String.fromCharCode(65 + index); // A, B, C, ...
    const texte = row.querySelector('.qcm-option-texte').value.trim();
    if (!texte) return;

    options.push({ id: lettre, texte });

    const radio = row.querySelector('input[type="radio"]');
    if (radio.checked) reponseAttendue = lettre;
  });

  return { options, reponseAttendue };
}

function buildMultiPayload() {
  const rows = [...multiElementsContainer.querySelectorAll('.multi-element-row')];
  const elements = [];

  rows.forEach((row) => {
    const label = row.querySelector('.multi-element-label').value.trim();
    const reponseAttendue = row.querySelector('.multi-element-reponse').value.trim();
    if (!label) return;
    elements.push({ label, reponse_attendue: reponseAttendue });
  });

  return elements;
}

missionForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const id = missionIdInput.value;
  const type = missionTypeSelect.value;
  const formData = new FormData();
  formData.append('titre', missionTitreInput.value.trim());
  formData.append('type_mission', type);
  formData.append('consigne', missionConsigneInput.value.trim());

  if (selectedMissionImageFile) {
    formData.append('image', selectedMissionImageFile);
  } else if (removeMissionImageRequested) {
    formData.append('remove_image', '1');
  }

  if (type === 'question_reponse') {
    formData.append('reponse_attendue_simple', missionReponseSimpleInput.value.trim());
  } else if (type === 'qcm') {
    const { options, reponseAttendue } = buildQcmPayload();
    if (options.length < 2) {
      window.alert('Ajoute au moins deux options de réponse pour un QCM.');
      return;
    }
    if (!reponseAttendue) {
      window.alert('Sélectionne la bonne réponse parmi les options.');
      return;
    }
    formData.append('options', JSON.stringify(options));
    formData.append('reponse_attendue_qcm', reponseAttendue);
  } else if (type === 'multi_reponses') {
    const elements = buildMultiPayload();
    if (!elements.length) {
      window.alert('Ajoute au moins un élément à faire deviner.');
      return;
    }
    formData.append('elements', JSON.stringify(elements));
  }
  // validation_admin : aucune donnée supplémentaire à envoyer.

  const url = id ? `/api/missions/${id}` : '/api/missions';
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, { method, body: formData });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      window.alert(data.message || 'Erreur lors de l\'enregistrement de la mission.');
      return;
    }
    resetMissionForm();
    loadMissions();
  } catch (err) {
    console.error('[Admin] Erreur de sauvegarde de la mission :', err);
    window.alert('Erreur réseau lors de l\'enregistrement de la mission.');
  }
});

resetMissionForm();

/* ============================================
   Lancer Partie — Configuration & Lobby
   ============================================ */
const partieConfigView = document.getElementById('partie-config');
const partieListeView = document.getElementById('partie-liste');
const partieListeItems = document.getElementById('partie-liste-items');
const partieNouvelleBtn = document.getElementById('partie-nouvelle-btn');
const partieRetourListeBtn = document.getElementById('partie-retour-liste');
const lobbyRetourListeBtn = document.getElementById('lobby-retour-liste');
const partieNomInput = document.getElementById('partie-nom');
const historiqueListe = document.getElementById('historique-liste');
const partieLobbyView = document.getElementById('partie-lobby');
const partieJoueursGrid = document.getElementById('partie-joueurs-grid');
const partieMissionsGrid = document.getElementById('partie-missions-grid');
const partieRolesChips = document.getElementById('partie-roles-chips');
const partieJoueursToggleAllBtn = document.getElementById('partie-joueurs-toggle-all');
const partieMissionsToggleAllBtn = document.getElementById('partie-missions-toggle-all');
const partieNbSaboteursInput = document.getElementById('partie-nb-saboteurs');
const partieNbMissionsInput = document.getElementById('partie-nb-missions');
const partieDureeConseilInput = document.getElementById('partie-duree-conseil');
const partieDureeSabotageInput = document.getElementById('partie-duree-sabotage');
const partieMaxSabotagesPartieInput = document.getElementById('partie-max-sabotages-partie');
const partieMaxSabotagesConseilInput = document.getElementById('partie-max-sabotages-conseil');
const partieMaxKillsConseilInput = document.getElementById('partie-max-kills-conseil');
const partieCooldownKillInput = document.getElementById('partie-cooldown-kill');
const partieMaxBrouillagesPartieInput = document.getElementById('partie-max-brouillages-partie');
const partieMaxBrouillagesConseilInput = document.getElementById('partie-max-brouillages-conseil');
const partieCooldownCamerasInput = document.getElementById('partie-cooldown-cameras');
const partieCooldownSabotageInput = document.getElementById('partie-cooldown-sabotage');
const partieMaxReparationsIngenieurInput = document.getElementById('partie-max-reparations-ingenieur');
const partieMaxRechargesCamerasIngenieurInput = document.getElementById('partie-max-recharges-cameras-ingenieur');
const partieModeVoteChips = document.getElementById('partie-mode-vote-chips');
const partieConfigError = document.getElementById('partie-config-error');
const partieCreerBtn = document.getElementById('partie-creer-btn');
const lobbyParticipants = document.getElementById('lobby-participants');
const lobbyPartieIdLabel = document.getElementById('partie-lobby-id');
const lobbySaveRolesBtn = document.getElementById('lobby-save-roles');
const lobbyDeletePartieBtn = document.getElementById('lobby-delete-partie');
const lobbyLancerBtn = document.getElementById('lobby-lancer');

/* --- Tableau de bord Live --- */
const partieDashboardView = document.getElementById('partie-dashboard');
const dashboardPlayersGrid = document.getElementById('dashboard-players-grid');
const dashboardPartieIdLabel = document.getElementById('partie-dashboard-id');
const dashboardTerminerBtn = document.getElementById('dashboard-terminer');
const dashboardSabotageBtn = document.getElementById('dashboard-sabotage');
const dashboardCamerasBtn = document.getElementById('dashboard-cameras');
const dashboardPosteReparation = document.getElementById('dashboard-poste-reparation');
const dashboardConseilBtn = document.getElementById('dashboard-conseil');
const dashboardVictoireImposteursBtn = document.getElementById('dashboard-victoire-imposteurs');
const dashboardCouncilBar = document.getElementById('dashboard-council-bar');
const dashboardCouncilPhaseLabel = document.getElementById('dashboard-council-phase');
const dashboardAudioOffBtn = document.getElementById('dashboard-audio-off');
const dashboardVoteOuvrirBtn = document.getElementById('dashboard-vote-ouvrir');
const dashboardVoteCloturerBtn = document.getElementById('dashboard-vote-cloturer');
const dashboardVoteProgress = document.getElementById('dashboard-vote-progress');
const dashboardFinConseilBtn = document.getElementById('dashboard-fin-conseil');
const dashboardLimitesSection = document.getElementById('dashboard-limites');
const dashboardLimitesContent = document.getElementById('dashboard-limites-content');
const playerDetailLimites = document.getElementById('player-detail-limites');

/* --- Panneau de détail du joueur --- */
const playerDetailOverlay = document.getElementById('player-detail-overlay');
const playerDetailClose = document.getElementById('player-detail-close');
const playerDetailAvatar = document.getElementById('player-detail-avatar');
const playerDetailNom = document.getElementById('player-detail-nom');
const playerDetailMeta = document.getElementById('player-detail-meta');
const playerDetailMissions = document.getElementById('player-detail-missions');

let joueurDetailActuel = null;

const ROLES_BASE_EXCLUS = ['imposteur', 'crewmate'];

const LABELS_RESULTAT = {
  crewmates: 'Victoire Crewmates',
  imposteurs: 'Victoire Imposteurs',
  amoureux: 'Victoire Amoureux',
};

let rolesCatalogue = [];
let partieActuelle = null;

function formatPartieLabel(partie) {
  const base = `#${partie.id}`;
  return partie.nom ? `${base} — ${partie.nom}` : base;
}

function formaterDatePartie(datePartie) {
  if (!datePartie) return '—';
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

function masquerToutesVuesPartie() {
  partieListeView.classList.add('is-hidden');
  partieListeView.hidden = true;
  partieConfigView.classList.add('is-hidden');
  partieConfigView.hidden = true;
  partieLobbyView.classList.add('is-hidden');
  partieLobbyView.hidden = true;
  partieDashboardView.classList.add('is-hidden');
  partieDashboardView.hidden = true;
}

function afficherErreurConfig(message) {
  if (!message) {
    partieConfigError.hidden = true;
    partieConfigError.textContent = '';
    return;
  }
  partieConfigError.hidden = false;
  partieConfigError.textContent = message;
}

function afficherVueListe() {
  masquerToutesVuesPartie();
  partieListeView.classList.remove('is-hidden');
  partieListeView.hidden = false;
  deverrouillerTabsPartie();
}

function afficherVueConfig() {
  masquerToutesVuesPartie();
  partieConfigView.classList.remove('is-hidden');
  partieConfigView.hidden = false;
  deverrouillerTabsPartie();
}

function afficherVueLobby() {
  masquerToutesVuesPartie();
  partieLobbyView.classList.remove('is-hidden');
  partieLobbyView.hidden = false;
  deverrouillerTabsPartie();
}

function afficherVueDashboard() {
  masquerToutesVuesPartie();
  partieDashboardView.classList.remove('is-hidden');
  partieDashboardView.hidden = false;
  dashboardTerminerBtn.disabled = false;
  verrouillerTabsPartie();
  if (dashboardLimitesSection) {
    dashboardLimitesSection.hidden = false;
  }
}

async function retournerVueListe() {
  partieActuelle = null;
  lobbyParticipants.innerHTML = '';
  arreterIntervalleLimitesAdmin();
  limitesEtatAdmin = null;
  if (dashboardLimitesSection) dashboardLimitesSection.hidden = true;
  await chargerListeParties();
  afficherVueListe();
}

async function retournerVueConfiguration() {
  partieActuelle = null;
  lobbyParticipants.innerHTML = '';
  resetPartieConfigForm();
  await loadPartieConfigData();
  afficherVueConfig();
}

async function chargerListeParties() {
  try {
    const res = await fetch('/api/parties?statut=attente');
    const data = await res.json();
    if (!res.ok || !data.success) {
      partieListeItems.innerHTML = '<p class="partie-liste__empty">Erreur de chargement.</p>';
      return;
    }
    renderListeParties(data.parties || []);
  } catch (err) {
    console.error('[Admin] Erreur chargement liste parties :', err);
    partieListeItems.innerHTML = '<p class="partie-liste__empty">Erreur réseau.</p>';
  }
}

function renderListeParties(parties) {
  if (!parties.length) {
    partieListeItems.innerHTML = '<p class="partie-liste__empty">Aucune partie en attente. Crée-en une nouvelle !</p>';
    return;
  }

  partieListeItems.innerHTML = parties.map((partie) => `
    <article class="partie-liste-card" data-id="${partie.id}">
      <div class="partie-liste-card__info">
        <h3 class="partie-liste-card__titre">${escapeHtml(formatPartieLabel(partie))}</h3>
        <p class="partie-liste-card__meta">
          ${escapeHtml(formaterDatePartie(partie.date_partie))}
          · ${partie.nb_joueurs} joueur(s)
          · ${partie.nb_saboteurs} saboteur(s)
        </p>
      </div>
      <div class="partie-liste-card__actions">
        <button type="button" class="btn-secondary" data-action="ouvrir">Ouvrir</button>
        <button type="button" class="btn-primary" data-action="lancer">Lancer</button>
        <button type="button" class="btn-delete" data-action="supprimer">Supprimer</button>
      </div>
    </article>
  `).join('');
}

async function ouvrirPartieLobby(id) {
  try {
    const res = await fetch(`/api/parties/${id}`);
    const data = await res.json();
    if (!res.ok || !data.success || !data.partie) {
      window.alert(data.message || 'Partie introuvable.');
      return;
    }
    if (data.partie.statut !== 'attente') {
      window.alert('Cette partie n\'est plus en attente.');
      await chargerListeParties();
      return;
    }
    if (!rolesCatalogue.length) await loadPartieConfigData();
    partieActuelle = data.partie;
    renderLobby(partieActuelle);
    afficherVueLobby();
  } catch (err) {
    console.error('[Admin] Erreur ouverture lobby :', err);
    window.alert('Erreur réseau.');
  }
}

async function lancerPartieParId(id) {
  const card = partieListeItems.querySelector(`.partie-liste-card[data-id="${id}"]`);
  const titre = card?.querySelector('.partie-liste-card__titre')?.textContent?.trim() || `#${id}`;
  if (!window.confirm(`Lancer la partie ${titre} ?`)) return;

  try {
    const res = await fetch(`/api/jeu/${id}/lancer`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors du lancement.');
      return;
    }
    socket.emit('admin:start-game', { id_jeu: id });
  } catch (err) {
    console.error('[Admin] Erreur lancement depuis liste :', err);
    window.alert('Erreur réseau.');
  }
}

async function supprimerPartieParId(id) {
  if (!window.confirm('Supprimer cette partie ? Cette action est irréversible.')) return;

  try {
    const res = await fetch(`/api/parties/${id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (res.status === 404 || (res.ok && data.success)) {
      await chargerListeParties();
      return;
    }
    window.alert(data.message || 'Erreur lors de la suppression.');
  } catch (err) {
    console.error('[Admin] Erreur suppression depuis liste :', err);
    window.alert('Erreur réseau.');
  }
}

partieListeItems.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-action]');
  if (!btn) return;
  const card = btn.closest('.partie-liste-card');
  const id = Number(card?.dataset.id);
  if (!id) return;

  if (btn.dataset.action === 'ouvrir') {
    await ouvrirPartieLobby(id);
  } else if (btn.dataset.action === 'lancer') {
    await lancerPartieParId(id);
  } else if (btn.dataset.action === 'supprimer') {
    await supprimerPartieParId(id);
  }
});

partieNouvelleBtn.addEventListener('click', () => retournerVueConfiguration());
partieRetourListeBtn.addEventListener('click', () => retournerVueListe());
lobbyRetourListeBtn.addEventListener('click', () => retournerVueListe());

async function chargerHistorique() {
  historiqueListe.innerHTML = '<p class="historique-liste__empty">Chargement...</p>';
  try {
    const res = await fetch('/api/parties?statut=termine');
    const data = await res.json();
    if (!res.ok || !data.success) {
      historiqueListe.innerHTML = '<p class="historique-liste__empty">Erreur de chargement.</p>';
      return;
    }
    renderHistorique(data.parties || []);
  } catch (err) {
    console.error('[Admin] Erreur chargement historique :', err);
    historiqueListe.innerHTML = '<p class="historique-liste__empty">Erreur réseau.</p>';
  }
}

function renderHistorique(parties) {
  if (!parties.length) {
    historiqueListe.innerHTML = '<p class="historique-liste__empty">Aucune partie terminée pour l\'instant.</p>';
    return;
  }

  historiqueListe.innerHTML = parties.map((partie) => {
    const resultat = partie.resultat
      ? (LABELS_RESULTAT[partie.resultat] || partie.resultat)
      : 'Partie terminée';
    return `
      <article class="historique-card">
        <div class="historique-card__info">
          <h3 class="historique-card__titre">${escapeHtml(formatPartieLabel(partie))}</h3>
          <p class="historique-card__meta">
            ${escapeHtml(formaterDatePartie(partie.date_partie))}
            · ${partie.nb_joueurs} joueur(s)
            · ${escapeHtml(resultat)}
          </p>
        </div>
        <a class="btn-secondary" href="/admin/journal/${partie.id}" target="_blank" rel="noopener">📋 Journal</a>
      </article>
    `;
  }).join('');
}

/* --- Grille joueurs (uniquement les non-admins, ce sont les seuls à jouer) --- */
function renderPartieJoueursGrid(joueurs) {
  partieJoueursGrid.innerHTML = '';

  if (!joueurs.length) {
    partieJoueursGrid.innerHTML = '<p class="players-grid__empty">Aucun joueur disponible.</p>';
    return;
  }

  joueurs.forEach((joueur) => {
    const label = document.createElement('label');
    label.className = 'selection-card';
    label.dataset.id = joueur.id;
    label.innerHTML = `
      <input type="checkbox" value="${joueur.id}">
      <img class="selection-card__avatar" src="${avatarUrl(joueur.photo)}" alt="Avatar de ${escapeHtml(joueur.nom)}">
      <span class="selection-card__nom">${escapeHtml(joueur.nom)}</span>
    `;
    partieJoueursGrid.appendChild(label);
  });
}

/* --- Grille missions --- */
function renderPartieMissionsGrid(missions) {
  partieMissionsGrid.innerHTML = '';

  if (!missions.length) {
    partieMissionsGrid.innerHTML = '<p class="missions-grid__empty">Aucune mission disponible.</p>';
    return;
  }

  missions.forEach((mission) => {
    const label = document.createElement('label');
    label.className = 'selection-card';
    label.dataset.id = mission.id;
    label.innerHTML = `
      <input type="checkbox" value="${mission.id}">
      <span class="selection-card__badge-type">${escapeHtml(missionTypeLabel(mission.type_mission))}</span>
      <span class="selection-card__titre">${escapeHtml(mission.titre)}</span>
    `;
    partieMissionsGrid.appendChild(label);
  });
}

/* --- Chips rôles spéciaux (tous les rôles sauf imposteur/crewmate, gérés à part) --- */
function renderRolesChips(roles) {
  partieRolesChips.innerHTML = '';

  roles
    .filter((role) => !ROLES_BASE_EXCLUS.includes(role.nom))
    .forEach((role) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'role-chip';
      chip.dataset.id = role.id;
      chip.innerHTML = `<span class="role-chip__nom">${escapeHtml(role.nom.replace(/_/g, ' '))}</span><span class="role-chip__desc">${escapeHtml(role.description || '')}</span>`;
      chip.title = role.description || '';
      partieRolesChips.appendChild(chip);
    });
}

partieRolesChips.addEventListener('click', (event) => {
  const chip = event.target.closest('.role-chip');
  if (!chip) return;
  chip.classList.toggle('is-selected');
});

/* --- Sélection / désélection des grilles --- */
function toggleAllCheckboxes(grid, forcer) {
  const checkboxes = [...grid.querySelectorAll('input[type="checkbox"]')];
  const toutCoche = checkboxes.length > 0 && checkboxes.every((cb) => cb.checked);
  const cible = forcer !== undefined ? forcer : !toutCoche;

  checkboxes.forEach((cb) => {
    cb.checked = cible;
    cb.closest('.selection-card')?.classList.toggle('is-selected', cible);
  });
}

function attacherToggleSelection(grid) {
  grid.addEventListener('change', (event) => {
    const checkbox = event.target.closest('input[type="checkbox"]');
    if (!checkbox) return;
    checkbox.closest('.selection-card')?.classList.toggle('is-selected', checkbox.checked);
  });
}

attacherToggleSelection(partieJoueursGrid);
attacherToggleSelection(partieMissionsGrid);

partieJoueursToggleAllBtn.addEventListener('click', () => toggleAllCheckboxes(partieJoueursGrid));
partieMissionsToggleAllBtn.addEventListener('click', () => toggleAllCheckboxes(partieMissionsGrid));

/* --- Chargement des données de configuration --- */
async function loadPartieConfigData() {
  try {
    const [resJoueurs, resMissions, resRoles] = await Promise.all([
      fetch('/api/joueurs'),
      fetch('/api/missions'),
      fetch('/api/roles'),
    ]);
    const [dataJoueurs, dataMissions, dataRoles] = await Promise.all([
      resJoueurs.json(),
      resMissions.json(),
      resRoles.json(),
    ]);

    const joueursJouables = (dataJoueurs.joueurs || []).filter((joueur) => !joueur.Admin);
    renderPartieJoueursGrid(joueursJouables);
    renderPartieMissionsGrid(dataMissions.missions || []);
    rolesCatalogue = dataRoles.roles || [];
    renderRolesChips(rolesCatalogue);
  } catch (err) {
    console.error('[Admin] Erreur de chargement de la configuration de partie :', err);
  }
}

/* --- Création de la partie --- */
function collecterIdsSelectionnes(grid) {
  return [...grid.querySelectorAll('input[type="checkbox"]:checked')].map((cb) => Number(cb.value));
}

function collecterRolesSelectionnes() {
  return [...partieRolesChips.querySelectorAll('.role-chip.is-selected')].map((chip) => Number(chip.dataset.id));
}

partieCreerBtn.addEventListener('click', async () => {
  afficherErreurConfig(null);

  const joueursSelectionnes = collecterIdsSelectionnes(partieJoueursGrid);
  const missionsSelectionnees = collecterIdsSelectionnes(partieMissionsGrid);
  const rolesSelectionnes = collecterRolesSelectionnes();
  const nbSaboteurs = Number(partieNbSaboteursInput.value);
  const nbMissionsParJoueur = Number(partieNbMissionsInput.value);
  const modeVote = partieModeVoteChips.querySelector('input[name="partie-mode-vote"]:checked')?.value || 'manuel';

  if (!joueursSelectionnes.length) {
    afficherErreurConfig('Sélectionne au moins un joueur.');
    return;
  }
  if (!missionsSelectionnees.length) {
    afficherErreurConfig('Sélectionne au moins une mission.');
    return;
  }

  partieCreerBtn.disabled = true;
  partieCreerBtn.textContent = 'Création en cours...';

  try {
    const res = await fetch('/api/parties', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nom: partieNomInput?.value?.trim() || null,
        joueurs: joueursSelectionnes,
        missions: missionsSelectionnees,
        roles: rolesSelectionnes,
        nb_saboteurs: nbSaboteurs,
        nb_missions_par_joueur: nbMissionsParJoueur,
        mode_vote: modeVote,
        duree_conseil_minutes: Number(partieDureeConseilInput.value),
        duree_sabotage_minutes: Number(partieDureeSabotageInput.value),
        max_sabotages_partie: Number(partieMaxSabotagesPartieInput.value),
        max_sabotages_entre_conseils: Number(partieMaxSabotagesConseilInput.value),
        max_kills_entre_conseils: Number(partieMaxKillsConseilInput.value),
        cooldown_kill_minutes: Number(partieCooldownKillInput.value),
        cooldown_cameras_minutes: Number(partieCooldownCamerasInput.value),
        cooldown_sabotage_minutes: Number(partieCooldownSabotageInput.value),
        max_brouillages_cameras_partie: Number(partieMaxBrouillagesPartieInput.value),
        max_brouillages_cameras_entre_conseils: Number(partieMaxBrouillagesConseilInput.value),
        max_reparations_sabotage_ingenieur: Number(partieMaxReparationsIngenieurInput.value),
        max_recharges_cameras_ingenieur: Number(partieMaxRechargesCamerasIngenieurInput.value),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      afficherErreurConfig(data.message || 'Erreur lors de la création de la partie.');
      return;
    }

    partieActuelle = data.partie;
    renderLobby(partieActuelle);
    afficherVueLobby();
  } catch (err) {
    console.error('[Admin] Erreur réseau lors de la création de la partie :', err);
    afficherErreurConfig('Erreur réseau lors de la création de la partie.');
  } finally {
    partieCreerBtn.disabled = false;
    partieCreerBtn.textContent = 'Créer la partie';
  }
});

/* --- Lobby : liste des participants + rôle modifiable --- */
function renderLobby(partie) {
  lobbyPartieIdLabel.textContent = formatPartieLabel(partie);
  lobbyParticipants.innerHTML = '';

  partie.participants.forEach((participant) => {
    const row = document.createElement('div');
    row.className = 'lobby-participant-row';
    row.dataset.idJoueur = participant.id_joueur;

    const optionsHtml = rolesCatalogue
      .map((role) => `<option value="${escapeHtml(role.nom)}" ${role.nom === participant.role ? 'selected' : ''}>${escapeHtml(role.nom.replace(/_/g, ' '))}</option>`)
      .join('');

    row.innerHTML = `
      <img class="lobby-participant-row__avatar" src="${avatarUrl(participant.photo)}" alt="Avatar de ${escapeHtml(participant.nom)}">
      <span class="lobby-participant-row__nom">${escapeHtml(participant.nom)}</span>
      <select class="lobby-participant-row__role">${optionsHtml}</select>
    `;

    lobbyParticipants.appendChild(row);
  });
}

lobbySaveRolesBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;

  const roles = [...lobbyParticipants.querySelectorAll('.lobby-participant-row')].map((row) => ({
    id_joueur: Number(row.dataset.idJoueur),
    role: row.querySelector('.lobby-participant-row__role').value,
  }));

  lobbySaveRolesBtn.disabled = true;
  try {
    const res = await fetch(`/api/parties/${partieActuelle.id}/roles`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roles }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de l\'enregistrement des rôles.');
      return;
    }
    partieActuelle = data.partie;
    renderLobby(partieActuelle);
    window.alert('Rôles enregistrés avec succès.');
  } catch (err) {
    console.error('[Admin] Erreur réseau lors de l\'enregistrement des rôles :', err);
    window.alert('Erreur réseau lors de l\'enregistrement des rôles.');
  } finally {
    lobbySaveRolesBtn.disabled = false;
  }
});

function resetPartieConfigForm() {
  toggleAllCheckboxes(partieJoueursGrid, false);
  toggleAllCheckboxes(partieMissionsGrid, false);
  partieRolesChips.querySelectorAll('.role-chip.is-selected').forEach((chip) => chip.classList.remove('is-selected'));
  partieNbSaboteursInput.value = 1;
  partieNbMissionsInput.value = 5;
  partieDureeConseilInput.value = 5;
  partieDureeSabotageInput.value = 5;
  partieMaxSabotagesPartieInput.value = 3;
  partieMaxSabotagesConseilInput.value = 1;
  partieMaxKillsConseilInput.value = 2;
  partieCooldownKillInput.value = 5;
  partieCooldownCamerasInput.value = 10;
  if (partieNomInput) partieNomInput.value = '';
  afficherErreurConfig(null);
}

lobbyDeletePartieBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;
  if (!window.confirm('Supprimer cette partie ? Cette action est irréversible.')) return;

  lobbyDeletePartieBtn.disabled = true;
  try {
    const res = await fetch(`/api/parties/${partieActuelle.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));

    // 404 = partie déjà absente ou plus en attente : on revient quand même à la config.
    if (res.status === 404 || (res.ok && data.success)) {
      await retournerVueListe();
      return;
    }

    window.alert(data.message || 'Erreur lors de la suppression de la partie.');
  } catch (err) {
    console.error('[Admin] Erreur réseau lors de la suppression de la partie :', err);
    window.alert('Erreur réseau lors de la suppression de la partie.');
  } finally {
    lobbyDeletePartieBtn.disabled = false;
  }
});

/* --- Lancement de la partie : passe le statut à `en_cours` puis prévient tout le monde --- */
lobbyLancerBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;

  lobbyLancerBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/lancer`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors du lancement de la partie.');
      lobbyLancerBtn.disabled = false;
      return;
    }

    // La bascule vers le Tableau de bord Live se fait via l'événement Socket.io
    // `game:started` (relayé par admin.handler.js), jamais directement ici.
    socket.emit('admin:start-game', { id_jeu: partieActuelle.id });
  } catch (err) {
    console.error('[Admin] Erreur réseau lors du lancement de la partie :', err);
    window.alert('Erreur réseau lors du lancement de la partie.');
    lobbyLancerBtn.disabled = false;
  }
});

/* --- Conseil — Phase 2 : "Éteindre l'audio (Voir les morts)" --- */
dashboardAudioOffBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;

  dashboardAudioOffBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/conseil/audio-off`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de l\'extinction de l\'audio.');
    }
    // La mise à jour de la barre Conseil se fait via l'événement Socket.io `council:audio_stopped`.
  } catch (err) {
    console.error('[Admin] Erreur réseau "Éteindre l\'audio" :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    dashboardAudioOffBtn.disabled = false;
  }
});

/* --- Conseil, Mode "vote" — Bouton "🗳️ Ouvrir le vote" --- */
dashboardVoteOuvrirBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;
  if (!window.confirm('Ouvrir le vote maintenant ? Les téléphones des joueurs vivants basculeront sur l\'écran de vote.')) return;

  dashboardVoteOuvrirBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/conseil/vote/ouvrir`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de l\'ouverture du vote.');
    }
    // La mise à jour de la barre Conseil se fait via l'événement Socket.io `council:vote_opened`.
  } catch (err) {
    console.error('[Admin] Erreur réseau "Ouvrir le vote" :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    dashboardVoteOuvrirBtn.disabled = false;
  }
});

/* --- Conseil, Mode "vote" — Bouton "🔒 Clôturer le vote" : révèle qui a voté pour
   qui (Projecteur) et applique l'éjection si le résultat n'est pas une égalité/Passer --- */
dashboardVoteCloturerBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;
  if (!window.confirm('Clôturer le vote maintenant ? Les votes en attente ne seront plus pris en compte.')) return;

  dashboardVoteCloturerBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/conseil/vote/cloturer`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de la clôture du vote.');
    }
    // La mise à jour de la barre Conseil se fait via l'événement Socket.io `council:vote_closed`.
  } catch (err) {
    console.error('[Admin] Erreur réseau "Clôturer le vote" :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    dashboardVoteCloturerBtn.disabled = false;
  }
});

/* --- Conseil — Bouton "Fin de Conseil" : reprise normale de la partie --- */
dashboardFinConseilBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;
  if (!window.confirm('Terminer le Conseil et reprendre la partie ?')) return;

  dashboardFinConseilBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/conseil/terminer`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de la terminaison du Conseil.');
    }
    // Si une victoire est déclarée, `game:ended` s'occupe de tout. Sinon,
    // `council:ended` remet la barre Conseil à jour.
  } catch (err) {
    console.error('[Admin] Erreur réseau "Fin de Conseil" :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    dashboardFinConseilBtn.disabled = false;
  }
});

/* --- Bouton "Sabotage" / "Résoudre le Sabotage" : bascule sabotage_actif en BDD --- */
dashboardSabotageBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;

  const activationEnCours = !partieActuelle.sabotage_actif;
  const confirmation = activationEnCours
    ? 'Déclencher un Sabotage maintenant ?'
    : 'Marquer ce Sabotage comme résolu ?';
  if (!window.confirm(confirmation)) return;

  dashboardSabotageBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/sabotage/toggle`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors du basculement du sabotage.');
    }
    // La mise à jour du bouton se fait via l'événement Socket.io `sabotage:started`/`sabotage:ended`.
  } catch (err) {
    console.error('[Admin] Erreur réseau lors du basculement du sabotage :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    dashboardSabotageBtn.disabled = false;
  }
});

/* --- Bouton "Brouiller les Caméras" / "Réparer les Caméras" (Salle de Sécurité) —
   bascule brouillage_cameras en BDD, indépendant du Sabotage classique --- */
dashboardCamerasBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;

  const activationEnCours = !partieActuelle.brouillage_cameras;
  const confirmation = activationEnCours
    ? 'Brouiller les caméras de la Salle de Sécurité maintenant ?'
    : 'Réparer les caméras (rétablir le signal) ?';
  if (!window.confirm(confirmation)) return;

  dashboardCamerasBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/cameras/toggle`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors du basculement du brouillage des caméras.');
    }
    // La mise à jour du bouton se fait via l'événement Socket.io `camera:jammed`/`camera:fixed`.
  } catch (err) {
    console.error('[Admin] Erreur réseau lors du basculement du brouillage des caméras :', err);
    window.alert('Erreur réseau, réessaie.');
  } finally {
    dashboardCamerasBtn.disabled = false;
  }
});

/* --- Bouton "Appeler un Conseil" (barre d'actions globales) --- */
dashboardConseilBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;
  if (!window.confirm('Appeler un Conseil maintenant ?')) return;

  dashboardConseilBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/conseil/appeler`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de l\'appel du Conseil.');
      dashboardConseilBtn.disabled = false;
    }
    // La mise à jour de la barre Conseil se fait via l'événement Socket.io `council:called`.
  } catch (err) {
    console.error('[Admin] Erreur réseau lors de l\'appel du Conseil :', err);
    window.alert('Erreur réseau, réessaie.');
    dashboardConseilBtn.disabled = false;
  }
});

/* --- Bouton manuel "Victoire Imposteurs (Sabotage non réparé)" --- */
dashboardVictoireImposteursBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;
  if (!window.confirm('Déclarer la victoire des Imposteurs (sabotage non réparé) ? Cette action est irréversible.')) return;

  dashboardVictoireImposteursBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/victoire-manuelle/imposteurs`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de la déclaration de victoire.');
      dashboardVictoireImposteursBtn.disabled = false;
    }
    // La bascule vers la vue Configuration se fait via l'événement Socket.io `game:ended`.
  } catch (err) {
    console.error('[Admin] Erreur réseau victoire manuelle Imposteurs :', err);
    window.alert('Erreur réseau, réessaie.');
    dashboardVictoireImposteursBtn.disabled = false;
  }
});

/* --- Terminer la partie --- */
dashboardTerminerBtn.addEventListener('click', async () => {
  if (!partieActuelle) return;
  if (!window.confirm('Terminer définitivement la partie ? Cette action est irréversible.')) return;

  dashboardTerminerBtn.disabled = true;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/terminer`, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de la terminaison de la partie.');
      dashboardTerminerBtn.disabled = false;
    }
    // La bascule vers la vue Configuration se fait via l'événement Socket.io `game:ended`.
  } catch (err) {
    console.error('[Admin] Erreur réseau lors de la terminaison de la partie :', err);
    window.alert('Erreur réseau lors de la terminaison de la partie.');
    dashboardTerminerBtn.disabled = false;
  }
});

/* ============================================
   Tableau de bord Live — supervision des joueurs
   ============================================ */
function roleLabel(role) {
  return String(role || '').replace(/_/g, ' ');
}

const LABELS_PHASE_CONSEIL = {
  appel: '— Phase 1 : Appel',
  revele: '— Phase 2 : Révélé',
  vote: '— Phase 3 : Vote en cours',
  resultat: '— Résultats du vote',
};

/**
 * Affiche/masque la barre Conseil et ses boutons selon la phase ET le mode de vote de
 * la partie (`mode_vote` — figé à la création, cf. Configuration de partie) :
 *   - 'manuel' (comportement historique) : uniquement "Éteindre l'audio" (Phase 1) et
 *     "Fin de Conseil" — l'éjection se fait via le panneau détail joueur.
 *   - 'vote' : après la révélation (Phase 2), "🗳️ Ouvrir le vote" devient disponible ;
 *     pendant le scrutin (Phase 3), seul "🔒 Clôturer le vote" reste visible (le bouton
 *     "Fin de Conseil" est volontairement masqué pour forcer la clôture du scrutin
 *     avant de reprendre la partie).
 * Désactive aussi le bouton "Appeler un Conseil" de la barre d'actions globales
 * pendant qu'un Conseil est déjà en cours (évite un double appel).
 */
function renderCouncilBar(partie) {
  const enConseil = !!partie.en_conseil;
  dashboardCouncilBar.hidden = !enConseil;
  dashboardConseilBtn.disabled = enConseil;
  if (!enConseil) return;

  const phase = partie.phase_conseil;
  const modeVote = partie.mode_vote === 'vote';
  dashboardCouncilPhaseLabel.textContent = LABELS_PHASE_CONSEIL[phase] || '';

  dashboardAudioOffBtn.hidden = phase !== 'appel';
  dashboardVoteOuvrirBtn.hidden = !(modeVote && phase === 'revele');
  dashboardVoteCloturerBtn.hidden = !(modeVote && phase === 'vote');
  dashboardVoteProgress.hidden = !(modeVote && phase === 'vote');
  if (dashboardVoteProgress.hidden) dashboardVoteProgress.textContent = '';
  dashboardFinConseilBtn.hidden = modeVote && phase === 'vote';
}

/**
 * Le bouton "Sabotage" de la barre d'actions globales devient "Résoudre le Sabotage"
 * (avec un style dédié) une fois `sabotage_actif` à `true` — même bouton, même route
 * (`PUT /jeu/:id/sabotage/toggle`), qui bascule dans les deux sens.
 */
function renderSabotageButton(partie) {
  const actif = !!partie.sabotage_actif;
  dashboardSabotageBtn.textContent = actif ? '🛠️ Résoudre le Sabotage' : '💣 Sabotage';
  dashboardSabotageBtn.classList.toggle('btn-dashboard-action--sabotage-actif', actif);
}

/**
 * Le bouton "Brouiller les Caméras" (Salle de Sécurité) devient "Réparer les Caméras"
 * une fois `brouillage_cameras` à `true` — même bouton, même route
 * (`PUT /jeu/:id/cameras/toggle`), indépendant du Sabotage classique.
 */
function renderCamerasButton(partie) {
  const actif = !!partie.brouillage_cameras;
  dashboardCamerasBtn.textContent = actif ? '🛠️ Réparer les Caméras' : '📡 Brouiller les Caméras';
  dashboardCamerasBtn.classList.toggle('btn-dashboard-action--cameras-actif', actif);
  renderPosteReparation(partie);
}

function renderPosteReparation(partie) {
  if (!dashboardPosteReparation) return;
  const poste = partie?.poste_reparation_actif;
  const visible = !!partie?.brouillage_cameras && !partie?.sabotage_actif && poste?.label;
  dashboardPosteReparation.hidden = !visible;
  dashboardPosteReparation.textContent = visible
    ? `📍 Terminal actif (animateur) : ${poste.label}`
    : '';
}

function renderDashboardPlayers(partie) {
  dashboardPartieIdLabel.textContent = formatPartieLabel(partie);
  renderCouncilBar(partie);
  renderSabotageButton(partie);
  renderCamerasButton(partie);
  dashboardPlayersGrid.innerHTML = '';

  if (!partie.participants.length) {
    dashboardPlayersGrid.innerHTML = '<p class="dashboard-players-grid__empty">Aucun participant.</p>';
    return;
  }

  partie.participants.forEach((participant) => {
    const total = participant.total_missions || 0;
    const reussies = participant.missions_reussies || 0;
    const pourcentage = total > 0 ? Math.round((reussies / total) * 100) : 0;
    const estMort = participant.etat === 'mort';

    const card = document.createElement('article');
    card.className = `dashboard-player-card${estMort ? ' is-dead' : ''}`;
    card.dataset.idJoueur = participant.id_joueur;

    card.innerHTML = `
      <img class="dashboard-player-card__avatar" src="${avatarUrl(participant.photo)}" alt="Avatar de ${escapeHtml(participant.nom)}">
      <p class="dashboard-player-card__nom">${escapeHtml(participant.nom)}</p>
      <span class="dashboard-player-card__role${participant.role === 'imposteur' ? ' dashboard-player-card__role--imposteur' : ''}">${escapeHtml(roleLabel(participant.role))}</span>
      <span class="dashboard-player-card__etat${estMort ? ' dashboard-player-card__etat--mort' : ''}">${estMort ? '💀 Mort' : '❤️ En vie'}</span>
      <div class="dashboard-player-card__progress-bar">
        <div class="dashboard-player-card__progress-fill" style="width: ${pourcentage}%"></div>
      </div>
      <span class="dashboard-player-card__progress-label">${reussies}/${total} missions réussies</span>
    `;

    dashboardPlayersGrid.appendChild(card);
  });
}

dashboardPlayersGrid.addEventListener('click', (event) => {
  const card = event.target.closest('.dashboard-player-card');
  if (!card) return;

  const idJoueur = Number(card.dataset.idJoueur);
  const participant = (partieActuelle?.participants || []).find((p) => p.id_joueur === idJoueur);
  if (participant) ouvrirDetailJoueur(participant);
});

/**
 * Charge la partie `en_cours`, s'il y en a une. Retourne `true` si une partie a été
 * trouvée et affichée (permet à `initPartiePanel` de savoir s'il faut plutôt regarder
 * le Lobby / la Configuration).
 */
async function loadDashboard() {
  try {
    const res = await fetch('/api/jeu/en-cours');
    if (!res.ok) return false;
    const data = await res.json();
    if (!data.partie) return false;

    partieActuelle = data.partie;
    renderDashboardPlayers(partieActuelle);
    afficherVueDashboard();
    await loadLimitesPartie(partieActuelle.id);
    return true;
  } catch (err) {
    console.error('[Admin] Erreur de chargement du Tableau de bord Live :', err);
    return false;
  }
}

/* ============================================
   Règles & cooldowns en direct (dashboard live)
   ============================================ */
let limitesEtatAdmin = null;
let intervalLimitesAdmin = null;

const CHAMPS_REGLES_ADMIN = [
  { cle: 'duree_conseil_minutes', label: 'Durée Conseil (min)' },
  { cle: 'duree_sabotage_minutes', label: 'Durée Sabotage (min)' },
  { cle: 'cooldown_kill_minutes', label: 'Cooldown kill (min)' },
  { cle: 'cooldown_sabotage_minutes', label: 'Cooldown sabotage (min)' },
  { cle: 'cooldown_cameras_minutes', label: 'Cooldown caméras (min)' },
  { cle: 'max_kills_entre_conseils', label: 'Kills max / Conseil' },
  { cle: 'max_sabotages_partie', label: 'Sabotages max / partie' },
  { cle: 'max_sabotages_entre_conseils', label: 'Sabotages max / Conseil' },
  { cle: 'max_brouillages_cameras_partie', label: 'Brouillages max / partie' },
  { cle: 'max_brouillages_cameras_entre_conseils', label: 'Brouillages max / Conseil' },
  { cle: 'max_reparations_sabotage_ingenieur', label: 'Répar. sabotage Ingénieur' },
  { cle: 'max_recharges_cameras_ingenieur', label: 'Recharges caméras Ingénieur' },
];

function texteCooldownRestant(dernierAt, minutes) {
  const sec = calculerCooldownRestant(dernierAt, minutes);
  return sec > 0 ? formaterDecompte(sec) : null;
}

function classeStatutCooldown(sec) {
  return sec > 0 ? 'dashboard-limites__statut--actif' : 'dashboard-limites__statut--pret';
}

function arreterIntervalleLimitesAdmin() {
  if (intervalLimitesAdmin) {
    clearInterval(intervalLimitesAdmin);
    intervalLimitesAdmin = null;
  }
}

function demarrerIntervalleLimitesAdmin() {
  arreterIntervalleLimitesAdmin();
  intervalLimitesAdmin = setInterval(() => {
    if (!limitesEtatAdmin || partieDashboardView.hidden) return;
    rafraichirLimitesLive();
    if (joueurDetailActuel && !playerDetailOverlay.hidden) {
      renderPlayerDetailLimites(joueurDetailActuel);
    }
  }, 1000);
}

async function loadLimitesPartie(idJeu) {
  if (!dashboardLimitesContent || !idJeu) return;
  try {
    const res = await fetch(`/api/jeu/${idJeu}/limites`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      dashboardLimitesContent.innerHTML = `<p class="dashboard-limites__empty">${escapeHtml(data.message || 'Impossible de charger les limites.')}</p>`;
      return;
    }
    limitesEtatAdmin = data.limites;
    renderLimitesPanel();
    demarrerIntervalleLimitesAdmin();
  } catch (err) {
    console.error('[Admin] Erreur chargement limites :', err);
    dashboardLimitesContent.innerHTML = '<p class="dashboard-limites__empty">Erreur réseau lors du chargement des limites.</p>';
  }
}

function construireHtmlLimitesLive() {
  const { regles, equipe, imposteurs, ingenieurs, en_conseil: enConseil } = limitesEtatAdmin;
  const cdSabotage = texteCooldownRestant(equipe.dernier_sabotage_at, regles.cooldown_sabotage_minutes);
  const sabotagesRestantsPartie = Math.max(0, regles.max_sabotages_partie - equipe.nb_sabotages_partie);
  const sabotagesRestantsConseil = Math.max(0, regles.max_sabotages_entre_conseils - equipe.nb_sabotages_depuis_conseil);

  let html = '';
  html += '<div class="dashboard-limites__section">';
  html += '<h3 class="dashboard-limites__section-title">💣 Sabotage — équipe</h3>';
  html += '<div class="dashboard-limites__row">';
  html += `<span class="dashboard-limites__statut ${classeStatutCooldown(cdSabotage ? calculerCooldownRestant(equipe.dernier_sabotage_at, regles.cooldown_sabotage_minutes) : 0)}">`;
  html += cdSabotage ? `Cooldown : ${cdSabotage}` : 'Cooldown : prêt';
  html += ` · ${sabotagesRestantsConseil} entre Conseils · ${sabotagesRestantsPartie} en partie`;
  if (equipe.sabotage_actif) html += ' · ⚠️ Sabotage actif';
  html += '</span>';
  html += '<button type="button" class="btn-limites-reset" data-reset-type="cooldown_sabotage">Reset cooldown</button>';
  html += '<button type="button" class="btn-limites-reset" data-reset-type="quota_sabotages_conseil">Reset quota Conseil</button>';
  html += '<button type="button" class="btn-limites-reset" data-reset-type="quota_sabotages_partie">Reset quota partie</button>';
  html += '</div></div>';

  if (imposteurs.length) {
    html += '<div class="dashboard-limites__section">';
    html += '<h3 class="dashboard-limites__section-title">🔪 Imposteurs</h3>';
    imposteurs.forEach((imp) => {
      const mort = imp.etat === 'mort';
      const cdKill = texteCooldownRestant(imp.dernier_kill_at, regles.cooldown_kill_minutes);
      const cdCam = texteCooldownRestant(imp.dernier_brouillage_cameras_at, regles.cooldown_cameras_minutes);
      const killsRestants = Math.max(0, regles.max_kills_entre_conseils - imp.nb_kills_depuis_conseil);
      const brouillagesRestantsConseil = Math.max(0, regles.max_brouillages_cameras_entre_conseils - imp.nb_brouillages_cameras_depuis_conseil);
      html += `<div class="dashboard-limites__row${mort ? ' dashboard-limites__row--mort' : ''}">`;
      html += `<span class="dashboard-limites__nom">${escapeHtml(imp.nom)}${mort ? ' 💀' : ''}</span>`;
      html += '<span class="dashboard-limites__statut">';
      html += cdKill
        ? `<span class="${classeStatutCooldown(calculerCooldownRestant(imp.dernier_kill_at, regles.cooldown_kill_minutes))}">Kill CD ${cdKill}</span>`
        : '<span class="dashboard-limites__statut--pret">Kill prêt</span>';
      html += ` · ${killsRestants} kill(s) restant(s)`;
      html += ' · ';
      html += cdCam
        ? `<span class="${classeStatutCooldown(calculerCooldownRestant(imp.dernier_brouillage_cameras_at, regles.cooldown_cameras_minutes))}">Cam CD ${cdCam}</span>`
        : '<span class="dashboard-limites__statut--pret">Cam prêt</span>';
      html += ` · ${brouillagesRestantsConseil} brouill. / Conseil`;
      html += '</span>';
      if (!mort) {
        html += `<button type="button" class="btn-limites-reset" data-reset-type="cooldown_kill" data-id-joueur="${imp.id_joueur}"${enConseil ? ' disabled title="Indisponible pendant un Conseil"' : ''}>Reset kill CD</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="cooldown_cameras" data-id-joueur="${imp.id_joueur}">Reset cam CD</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="quota_kills_conseil" data-id-joueur="${imp.id_joueur}">Reset kills</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="quota_brouillages_conseil" data-id-joueur="${imp.id_joueur}">Reset brouill. Conseil</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="quota_brouillages_partie" data-id-joueur="${imp.id_joueur}">Reset brouill. partie</button>`;
      }
      html += '</div>';
    });
    html += '</div>';
  }

  if (ingenieurs.length) {
    html += '<div class="dashboard-limites__section">';
    html += '<h3 class="dashboard-limites__section-title">🔧 Ingénieurs</h3>';
    ingenieurs.forEach((ing) => {
      const mort = ing.etat === 'mort';
      const reparRestants = Math.max(0, regles.max_reparations_sabotage_ingenieur - ing.nb_reparations_sabotage_ingenieur);
      const rechargesRestantes = Math.max(0, regles.max_recharges_cameras_ingenieur - ing.nb_recharges_cameras_utilisees);
      html += `<div class="dashboard-limites__row${mort ? ' dashboard-limites__row--mort' : ''}">`;
      html += `<span class="dashboard-limites__nom">${escapeHtml(ing.nom)}${mort ? ' 💀' : ''}</span>`;
      html += `<span class="dashboard-limites__statut">${reparRestants} répar. sabotage · ${rechargesRestantes} recharges caméras</span>`;
      if (!mort) {
        html += `<button type="button" class="btn-limites-reset" data-reset-type="ingenier_reparations" data-id-joueur="${ing.id_joueur}">Reset réparations</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="ingenier_recharges" data-id-joueur="${ing.id_joueur}">Reset recharges</button>`;
      }
      html += '</div>';
    });
    html += '</div>';
  }

  html += '<div class="dashboard-limites__actions-globales">';
  html += `<button type="button" class="btn-limites-reset btn-limites-reset--danger" data-reset-type="tous_cooldowns"${enConseil ? ' disabled title="Indisponible pendant un Conseil"' : ''}>Reset tous les cooldowns</button>`;
  html += '<button type="button" class="btn-limites-reset" data-reset-type="tous_quotas_conseil">Reset tous les quotas entre Conseils</button>';
  html += '</div>';

  return html;
}

function rafraichirLimitesLive() {
  const liveEl = document.getElementById('dashboard-limites-live');
  if (!liveEl || !limitesEtatAdmin) return;
  liveEl.innerHTML = construireHtmlLimitesLive();
}

function renderLimitesPanel() {
  if (!limitesEtatAdmin || !dashboardLimitesContent) return;

  const { regles } = limitesEtatAdmin;

  let html = '';
  html += '<form class="dashboard-limites__form" id="dashboard-limites-form">';
  html += '<div class="dashboard-limites__regles">';
  CHAMPS_REGLES_ADMIN.forEach(({ cle, label }) => {
    html += `<div class="form-group"><label for="limites-${cle}">${escapeHtml(label)}</label>`;
    html += `<input type="number" id="limites-${cle}" name="${cle}" min="0" value="${Number(regles[cle] ?? 0)}"></div>`;
  });
  html += '</div>';
  html += '<button type="submit" class="btn-limites-apply dashboard-limites__apply" id="dashboard-limites-apply">Appliquer les règles</button>';
  html += '</form>';
  html += '<div id="dashboard-limites-live"></div>';

  dashboardLimitesContent.innerHTML = html;
  rafraichirLimitesLive();

  const form = document.getElementById('dashboard-limites-form');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    await appliquerLimitesRegles(form);
  });
}

async function rafraichirLimitesDepuisServeur() {
  if (!partieActuelle || partieDashboardView.hidden) return;
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/limites`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) return;
    limitesEtatAdmin = data.limites;
    if (partieActuelle) partieActuelle.en_conseil = limitesEtatAdmin.en_conseil;
    rafraichirLimitesLive();
    if (joueurDetailActuel && !playerDetailOverlay.hidden) {
      renderPlayerDetailLimites(joueurDetailActuel);
    }
  } catch (err) {
    console.error('[Admin] Erreur sync limites :', err);
  }
}

async function appliquerLimitesRegles(form) {
  if (!partieActuelle) return;
  const btn = form.querySelector('#dashboard-limites-apply') || form.querySelector('.btn-limites-apply');
  const body = {};
  CHAMPS_REGLES_ADMIN.forEach(({ cle }) => {
    const input = form.querySelector(`[name="${cle}"]`);
    if (input) body[cle] = Number(input.value);
  });

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Application...';
  }
  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/limites`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de la modification des règles.');
      return;
    }
    limitesEtatAdmin = data.limites;
    renderLimitesPanel();
    if (joueurDetailActuel) renderPlayerDetailLimites(joueurDetailActuel);
  } catch (err) {
    console.error('[Admin] Erreur application règles :', err);
    window.alert('Erreur réseau lors de la modification des règles.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Appliquer les règles';
    }
  }
}

async function executerResetLimites(type, idJoueur) {
  if (!partieActuelle) return;
  const libelles = {
    cooldown_kill: 'cooldown kill',
    cooldown_cameras: 'cooldown brouillage caméras',
    cooldown_sabotage: 'cooldown sabotage équipe',
    quota_kills_conseil: 'quota kills entre Conseils',
    quota_brouillages_conseil: 'quota brouillages entre Conseils',
    quota_brouillages_partie: 'quota brouillages partie',
    quota_sabotages_conseil: 'quota sabotages entre Conseils',
    quota_sabotages_partie: 'quota sabotages partie',
    ingenier_reparations: 'réparations Ingénieur',
    ingenier_recharges: 'recharges caméras Ingénieur',
    tous_cooldowns: 'tous les cooldowns',
    tous_quotas_conseil: 'tous les quotas entre Conseils',
  };
  const libelle = libelles[type] || type;
  if (!window.confirm(`Confirmer le reset : ${libelle}${idJoueur ? ' pour ce joueur' : ''} ?`)) return;

  try {
    const res = await fetch(`/api/jeu/${partieActuelle.id}/limites/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, id_joueur: idJoueur || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors du reset.');
      return;
    }
    limitesEtatAdmin = data.limites;
    rafraichirLimitesLive();
    if (joueurDetailActuel) renderPlayerDetailLimites(joueurDetailActuel);
  } catch (err) {
    console.error('[Admin] Erreur reset limites :', err);
    window.alert('Erreur réseau lors du reset.');
  }
}

if (dashboardLimitesContent) {
  dashboardLimitesContent.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-reset-type]');
    if (!btn || btn.disabled) return;
    const type = btn.dataset.resetType;
    const idJoueur = btn.dataset.idJoueur ? Number(btn.dataset.idJoueur) : null;
    executerResetLimites(type, idJoueur);
  });
}

function renderPlayerDetailLimites(participant) {
  if (!playerDetailLimites || !limitesEtatAdmin) {
    if (playerDetailLimites) playerDetailLimites.hidden = true;
    return;
  }

  const { regles, equipe, en_conseil: enConseil } = limitesEtatAdmin;
  const role = participant.role;
  let html = '';
  let visible = false;

  if (role === 'imposteur') {
    const imp = limitesEtatAdmin.imposteurs.find((i) => i.id_joueur === participant.id_joueur);
    if (imp) {
      visible = true;
      const cdKill = texteCooldownRestant(imp.dernier_kill_at, regles.cooldown_kill_minutes);
      const cdCam = texteCooldownRestant(imp.dernier_brouillage_cameras_at, regles.cooldown_cameras_minutes);
      const killsRestants = Math.max(0, regles.max_kills_entre_conseils - imp.nb_kills_depuis_conseil);
      const brouillagesRestantsConseil = Math.max(0, regles.max_brouillages_cameras_entre_conseils - imp.nb_brouillages_cameras_depuis_conseil);
      const brouillagesRestantsPartie = Math.max(0, regles.max_brouillages_cameras_partie - imp.nb_brouillages_cameras_partie);
      html += '<h3 class="player-detail-panel__limites-title">Limites Imposteur</h3>';
      html += `<p class="player-detail-panel__limites-row">Kill : ${cdKill ? `cooldown ${cdKill}` : 'prêt'} · ${killsRestants} restant(s) avant Conseil</p>`;
      html += `<p class="player-detail-panel__limites-row">Caméras : ${cdCam ? `cooldown ${cdCam}` : 'prêt'} · ${brouillagesRestantsConseil} brouill. / Conseil · ${brouillagesRestantsPartie} / partie</p>`;
      if (participant.etat !== 'mort') {
        html += '<div class="player-detail-panel__limites-actions">';
        html += `<button type="button" class="btn-limites-reset" data-reset-type="cooldown_kill" data-id-joueur="${imp.id_joueur}"${enConseil ? ' disabled' : ''}>Reset kill CD</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="cooldown_cameras" data-id-joueur="${imp.id_joueur}">Reset cam CD</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="quota_kills_conseil" data-id-joueur="${imp.id_joueur}">Reset kills</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="quota_brouillages_conseil" data-id-joueur="${imp.id_joueur}">Reset brouill.</button>`;
        html += '</div>';
      }
    }
  } else if (role === 'ingenieur') {
    const ing = limitesEtatAdmin.ingenieurs.find((i) => i.id_joueur === participant.id_joueur);
    if (ing) {
      visible = true;
      const reparRestants = Math.max(0, regles.max_reparations_sabotage_ingenieur - ing.nb_reparations_sabotage_ingenieur);
      const rechargesRestantes = Math.max(0, regles.max_recharges_cameras_ingenieur - ing.nb_recharges_cameras_utilisees);
      html += '<h3 class="player-detail-panel__limites-title">Limites Ingénieur</h3>';
      html += `<p class="player-detail-panel__limites-row">${reparRestants} réparation(s) sabotage · ${rechargesRestantes} recharge(s) caméras</p>`;
      if (participant.etat !== 'mort') {
        html += '<div class="player-detail-panel__limites-actions">';
        html += `<button type="button" class="btn-limites-reset" data-reset-type="ingenier_reparations" data-id-joueur="${ing.id_joueur}">Reset réparations</button>`;
        html += `<button type="button" class="btn-limites-reset" data-reset-type="ingenier_recharges" data-id-joueur="${ing.id_joueur}">Reset recharges</button>`;
        html += '</div>';
      }
    }
  }

  if (!visible) {
    playerDetailLimites.hidden = true;
    playerDetailLimites.innerHTML = '';
    return;
  }

  playerDetailLimites.hidden = false;
  playerDetailLimites.innerHTML = html;
}

if (playerDetailLimites) {
  playerDetailLimites.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-reset-type]');
    if (!btn || btn.disabled) return;
    executerResetLimites(btn.dataset.resetType, btn.dataset.idJoueur ? Number(btn.dataset.idJoueur) : null);
  });
}

function formatReponseAttendue(mission) {
  const donnees = mission.donnees || {};

  if (mission.type_mission === 'question_reponse') {
    return donnees.reponse_attendue || '—';
  }

  if (mission.type_mission === 'qcm') {
    const bonneOption = (donnees.options || []).find((option) => option.id === donnees.reponse_attendue);
    return bonneOption ? `${bonneOption.texte} (${donnees.reponse_attendue})` : (donnees.reponse_attendue || '—');
  }

  if (mission.type_mission === 'multi_reponses') {
    return (donnees.elements || [])
      .map((element) => `${element.label} → ${element.reponse_attendue}`)
      .join(' · ') || '—';
  }

  if (mission.type_mission === 'validation_admin') {
    return donnees.code_animateur ? `Code animateur : ${donnees.code_animateur}` : 'Validation manuelle uniquement';
  }

  return '—';
}

function renderPlayerMissions(missions) {
  playerDetailMissions.innerHTML = '';

  if (!missions.length) {
    playerDetailMissions.innerHTML = '<p class="player-detail-panel__missions-empty">Aucune mission assignée.</p>';
    return;
  }

  missions.forEach((mission) => {
    const card = document.createElement('article');
    card.className = 'player-detail-mission';
    card.dataset.idDefi = mission.id_defi;

    card.innerHTML = `
      <div class="player-detail-mission__header">
        <span class="player-detail-mission__titre">${escapeHtml(mission.titre)}</span>
        <span class="player-detail-mission__statut${mission.est_reussie ? ' player-detail-mission__statut--reussie' : ''}">${mission.est_reussie ? 'Réussie' : 'En attente'}</span>
      </div>
      <p class="player-detail-mission__consigne">${escapeHtml((mission.donnees || {}).consigne || '')}</p>
      <p class="player-detail-mission__reponse"><strong>Réponse attendue :</strong> ${escapeHtml(formatReponseAttendue(mission))}</p>
      ${mission.est_reussie ? '' : '<button type="button" class="btn-valider-mission" data-action="valider-mission">Valider manuellement</button>'}
    `;

    playerDetailMissions.appendChild(card);
  });
}

async function loadPlayerMissions(idJeu, idJoueur) {
  try {
    const res = await fetch(`/api/jeu/${idJeu}/joueur/${idJoueur}/missions`);
    if (!res.ok) return;
    const data = await res.json();
    renderPlayerMissions(data.missions || []);
  } catch (err) {
    console.error('[Admin] Erreur de chargement des missions du joueur :', err);
  }
}

function ouvrirDetailJoueur(participant) {
  joueurDetailActuel = participant;

  playerDetailAvatar.src = avatarUrl(participant.photo);
  playerDetailAvatar.alt = `Avatar de ${participant.nom}`;
  playerDetailNom.textContent = participant.nom;

  const total = participant.total_missions || 0;
  const reussies = participant.missions_reussies || 0;
  const estMort = participant.etat === 'mort';
  playerDetailMeta.textContent = `${roleLabel(participant.role)} · ${estMort ? '💀 Mort' : '❤️ En vie'} · ${reussies}/${total} missions réussies`;

  // Bouton "Éliminer" — visible uniquement si le joueur est encore en vie
  let btnEliminer = document.getElementById('btn-eliminer-joueur');
  if (!btnEliminer) {
    btnEliminer = document.createElement('button');
    btnEliminer.id = 'btn-eliminer-joueur';
    btnEliminer.type = 'button';
    btnEliminer.className = 'btn-eliminer-joueur';
    document.querySelector('.player-detail-panel__header').after(btnEliminer);
  }
  const enConseil = !!(partieActuelle && partieActuelle.en_conseil);
  // Mode "vote" : l'éjection se décide par le scrutin (cf. "🔒 Clôturer le vote"),
  // jamais manuellement — le bouton reste donc caché pendant tout le Conseil.
  const ejectionManuelleBloquee = enConseil && partieActuelle.mode_vote === 'vote';
  btnEliminer.textContent = enConseil ? '🚀 Éjecter ce joueur' : '💀 Éliminer ce joueur';
  btnEliminer.hidden = estMort || ejectionManuelleBloquee;
  btnEliminer.disabled = false;

  playerDetailOverlay.classList.remove('is-hidden');
  playerDetailOverlay.hidden = false;

  loadPlayerMissions(partieActuelle.id, participant.id_joueur);
  renderPlayerDetailLimites(participant);
}

function fermerDetailJoueur() {
  joueurDetailActuel = null;
  playerDetailOverlay.classList.add('is-hidden');
  playerDetailOverlay.hidden = true;
  playerDetailMissions.innerHTML = '';
}

playerDetailClose.addEventListener('click', fermerDetailJoueur);

playerDetailOverlay.addEventListener('click', (event) => {
  if (event.target === playerDetailOverlay) fermerDetailJoueur();
});

// Délégation sur le panneau entier (le bouton est créé dynamiquement). Pendant un
// Conseil, "Éliminer" devient une ÉJECTION (déclenche l'animation Projecteur, aucun
// check de fin de partie immédiat) ; hors Conseil, c'est une élimination classique
// (écran rouge victime, dashboard, Médecin — jamais le Projecteur).
document.querySelector('.player-detail-panel').addEventListener('click', async (event) => {
  const button = event.target.closest('#btn-eliminer-joueur');
  if (!button || !partieActuelle || !joueurDetailActuel) return;
  if (joueurDetailActuel.etat === 'mort') return;

  const enConseil = !!partieActuelle.en_conseil;
  const verbe = enConseil ? 'Éjecter' : 'Éliminer';
  const labelBouton = enConseil ? '🚀 Éjecter ce joueur' : '💀 Éliminer ce joueur';
  if (!window.confirm(`${verbe} ${joueurDetailActuel.nom} ? Cette action ne peut pas être annulée.`)) return;

  button.disabled = true;
  button.textContent = enConseil ? 'Éjection...' : 'Élimination...';

  const url = enConseil
    ? `/api/jeu/${partieActuelle.id}/joueur/${joueurDetailActuel.id_joueur}/ejecter`
    : `/api/jeu/${partieActuelle.id}/joueur/${joueurDetailActuel.id_joueur}/eliminer`;

  try {
    const res = await fetch(url, { method: 'PUT' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || `Erreur lors de ${enConseil ? "l'éjection" : "l'élimination"} du joueur.`);
      button.disabled = false;
      button.textContent = labelBouton;
      return;
    }
    // La mise à jour de l'affichage se fait via l'événement Socket.io `player:eliminated`
    // (hors Conseil) ou `council:ejection` (pendant un Conseil).
  } catch (err) {
    console.error('[Admin] Erreur réseau lors de l\'élimination/éjection du joueur :', err);
    window.alert('Erreur réseau, réessaie.');
    button.disabled = false;
    button.textContent = labelBouton;
  }
});

playerDetailMissions.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action="valider-mission"]');
  if (!button || !partieActuelle || !joueurDetailActuel) return;

  const card = button.closest('.player-detail-mission');
  const idDefi = card.dataset.idDefi;

  button.disabled = true;
  button.textContent = 'Validation...';

  try {
    const res = await fetch(
      `/api/jeu/${partieActuelle.id}/joueur/${joueurDetailActuel.id_joueur}/defi/${idDefi}/valider`,
      { method: 'PUT' }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      window.alert(data.message || 'Erreur lors de la validation manuelle de la mission.');
      button.disabled = false;
      button.textContent = 'Valider manuellement';
      return;
    }
    // La mise à jour de l'affichage (carte + panneau) se fait via l'événement
    // Socket.io `mission:validated:admin`, pas directement ici.
  } catch (err) {
    console.error('[Admin] Erreur réseau lors de la validation manuelle :', err);
    window.alert('Erreur réseau lors de la validation manuelle.');
    button.disabled = false;
    button.textContent = 'Valider manuellement';
  }
});

/* --- Événements Socket.io : lancement de partie + validation manuelle --- */
socket.on('game:started', async (data) => {
  console.log('[Admin] game:started', data);
  await loadDashboard();
});

// Validation d'une mission par un joueur (bypass furtif Imposteur, ou réponse
// vérifiée d'un Crewmate) — émis par player.controller.js. Ne contient que la
// progression personnelle, contrairement à `mission:validated:admin` ; on relit donc
// juste `missions_reussies` sur la carte concernée pour rester synchronisé.
socket.on('mission:updated', (data) => {
  console.log('[Admin] mission:updated', data);

  if (partieActuelle && partieActuelle.id === data.id_jeu && data.personal) {
    const index = partieActuelle.participants.findIndex((p) => p.id_joueur === data.id_joueur);
    if (index !== -1) {
      partieActuelle.participants[index].missions_reussies = data.personal.reussies;
      partieActuelle.participants[index].total_missions = data.personal.total;
      if (!partieDashboardView.hidden) renderDashboardPlayers(partieActuelle);
    }
  }

  if (joueurDetailActuel && joueurDetailActuel.id_joueur === data.id_joueur) {
    loadPlayerMissions(data.id_jeu, data.id_joueur);
  }
});

socket.on('mission:validated:admin', (data) => {
  console.log('[Admin] mission:validated:admin', data);

  if (partieActuelle && partieActuelle.id === data.id_jeu && data.participant) {
    const index = partieActuelle.participants.findIndex((p) => p.id_joueur === data.id_joueur);
    if (index !== -1) {
      partieActuelle.participants[index] = data.participant;
      if (!partieDashboardView.hidden) renderDashboardPlayers(partieActuelle);
    }
  }

  if (joueurDetailActuel && joueurDetailActuel.id_joueur === data.id_joueur) {
    if (data.participant) joueurDetailActuel = data.participant;
    loadPlayerMissions(data.id_jeu, data.id_joueur);
  }
});

socket.on('player:eliminated', (data) => {
  console.log('[Admin] player:eliminated', data);

  if (partieActuelle && partieActuelle.id === data.id_jeu && data.participant) {
    const index = partieActuelle.participants.findIndex((p) => p.id_joueur === data.id_joueur);
    if (index !== -1) {
      partieActuelle.participants[index] = data.participant;
      if (!partieDashboardView.hidden) renderDashboardPlayers(partieActuelle);
    }
  }

  // Si le panneau de détail de ce joueur est ouvert, rafraîchir son état
  if (joueurDetailActuel && joueurDetailActuel.id_joueur === data.id_joueur && data.participant) {
    ouvrirDetailJoueur(data.participant);
  }
  rafraichirLimitesDepuisServeur();
});

/* --- Sabotage : le bouton "Sabotage"/"Résoudre le Sabotage" se met à jour, peu importe
   qui a déclenché l'action (un Imposteur depuis son téléphone, ou l'Admin lui-même). --- */
socket.on('sabotage:started', (data) => {
  console.log('[Admin] sabotage:started', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.sabotage_actif = true;
  if (!partieDashboardView.hidden) renderSabotageButton(partieActuelle);
  rafraichirLimitesDepuisServeur();
});

socket.on('sabotage:ended', (data) => {
  console.log('[Admin] sabotage:ended', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.sabotage_actif = false;
  if (!partieDashboardView.hidden) renderSabotageButton(partieActuelle);
  rafraichirLimitesDepuisServeur();
});

/* --- Caméras (Salle de Sécurité) : le bouton se met à jour, peu importe qui a
   déclenché l'action (un Imposteur depuis son téléphone, ou l'Admin lui-même). --- */
socket.on('camera:jammed', (data) => {
  console.log('[Admin] camera:jammed', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.brouillage_cameras = true;
  if (!partieDashboardView.hidden) {
    renderCamerasButton(partieActuelle);
  }
  rafraichirLimitesDepuisServeur();
});

socket.on('camera:fixed', (data) => {
  console.log('[Admin] camera:fixed', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.brouillage_cameras = false;
  partieActuelle.poste_reparation_actif = null;
  if (!partieDashboardView.hidden) renderCamerasButton(partieActuelle);
  rafraichirLimitesDepuisServeur();
});

/* --- Conseil — Phase 1/2/3 : la barre Conseil se met à jour, peu importe qui a
   déclenché l'action (un joueur peut appeler le Conseil depuis son téléphone). --- */
socket.on('council:called', (data) => {
  console.log('[Admin] council:called', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.en_conseil = true;
  partieActuelle.phase_conseil = 'appel';
  if (!partieDashboardView.hidden) renderCouncilBar(partieActuelle);
  rafraichirLimitesDepuisServeur();
});

socket.on('council:audio_stopped', (data) => {
  console.log('[Admin] council:audio_stopped', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.phase_conseil = 'revele';
  if (!partieDashboardView.hidden) renderCouncilBar(partieActuelle);
});

/* --- Conseil, Mode "vote" — Phase 3 (Ouverture/clôture du scrutin) --- */
socket.on('council:vote_opened', (data) => {
  console.log('[Admin] council:vote_opened', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.phase_conseil = 'vote';
  if (!partieDashboardView.hidden) renderCouncilBar(partieActuelle);
});

// Compteur de participation UNIQUEMENT (aucune identité révélée avant la clôture).
socket.on('council:vote_progress', (data) => {
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  if (dashboardVoteProgress.hidden) return;
  dashboardVoteProgress.textContent = `🗳️ ${data.votants} / ${data.total_vivants} ont voté`;
});

socket.on('council:vote_closed', (data) => {
  console.log('[Admin] council:vote_closed', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.phase_conseil = 'resultat';

  if (data.ejecte) {
    const index = partieActuelle.participants.findIndex((p) => p.id_joueur === data.ejecte.id_joueur);
    if (index !== -1) partieActuelle.participants[index].etat = 'mort';
  }

  if (!partieDashboardView.hidden) renderDashboardPlayers(partieActuelle);
});

socket.on('council:ejection', (data) => {
  console.log('[Admin] council:ejection', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu || !data.participant) return;

  const index = partieActuelle.participants.findIndex((p) => p.id_joueur === data.id_joueur);
  if (index !== -1) {
    partieActuelle.participants[index] = data.participant;
    if (!partieDashboardView.hidden) renderDashboardPlayers(partieActuelle);
  }

  if (joueurDetailActuel && joueurDetailActuel.id_joueur === data.id_joueur) {
    ouvrirDetailJoueur(data.participant);
  }
});

socket.on('council:ended', (data) => {
  console.log('[Admin] council:ended', data);
  if (!partieActuelle || partieActuelle.id !== data.id_jeu) return;
  partieActuelle.en_conseil = false;
  partieActuelle.phase_conseil = null;
  if (!partieDashboardView.hidden) renderCouncilBar(partieActuelle);
  rafraichirLimitesDepuisServeur();
});

socket.on('game:ended', async (data) => {
  console.log('[Admin] game:ended', data);
  partieActuelle = null;
  fermerDetailJoueur();
  await retournerVueListe();
});

/* --- Initialisation : restaure le Tableau de bord Live ou la liste des parties en attente --- */
async function initPartiePanel() {
  await loadPartieConfigData();

  const partieEnCoursAffichee = await loadDashboard();
  if (partieEnCoursAffichee) return;

  await chargerListeParties();
  afficherVueListe();
}

initAdminPage();
loadPlayers();
loadMissions();
initPartiePanel();
