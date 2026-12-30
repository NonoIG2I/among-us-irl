const { getDb } = require('../config/database');
const { getIO } = require('../sockets');
const { query } = require('../utils/db.util');

/** Libellés affichés au Détective pour les causes de mort (sans nom du tueur). */
const LIBELLES_CAUSE_MORT = {
  'mort:kill_imposteur': 'Tué en secret',
  'mort:elimination_admin': 'Éliminé par l\'animateur',
  'mort:ejection_vote': 'Éjecté au vote',
  'mort:ejection_conseil': 'Éjecté au Conseil',
  'mort:sherif_tir_reussi': 'Tué par le Shérif',
  'mort:sherif_echec': 'Mort (tir du Shérif raté)',
  'mort:amoureux_cascade': 'Mort (Amoureux)',
  'mort:signalement_joueur': 'Signalement du joueur',
  'mort:inconnue': 'Mort',
};

async function nomJoueur(db, idJoueur) {
  if (idJoueur == null) return null;
  const rows = await query(db, 'SELECT nom FROM joueurs WHERE id = ? LIMIT 1', [idJoueur]);
  return rows[0]?.nom || `Joueur #${idJoueur}`;
}

async function chargerEntree(db, idEntree) {
  const rows = await query(
    db,
    `SELECT j.id, j.id_jeu, j.categorie, j.action, j.id_joueur, j.id_acteur,
            j.message, j.visible_detective, j.conseil_numero, j.heure,
            sj.nom AS nom_joueur, sa.nom AS nom_acteur
     FROM journal_partie j
     LEFT JOIN joueurs sj ON sj.id = j.id_joueur
     LEFT JOIN joueurs sa ON sa.id = j.id_acteur
     WHERE j.id = ?`,
    [idEntree]
  );
  return rows[0] || null;
}

function emitEntreeJournal(entree) {
  if (!entree) return;
  const payload = {
    id: entree.id,
    id_jeu: entree.id_jeu,
    categorie: entree.categorie,
    action: entree.action,
    id_joueur: entree.id_joueur,
    id_acteur: entree.id_acteur,
    nom_joueur: entree.nom_joueur,
    nom_acteur: entree.nom_acteur,
    message: entree.message,
    visible_detective: Boolean(entree.visible_detective),
    conseil_numero: entree.conseil_numero,
    heure: entree.heure,
  };
  getIO().to('room:admin').emit('journal:entry', payload);
  getIO().to('room:journal').emit('journal:entry', payload);
}

/**
 * Enregistre une entrée dans le journal et la diffuse en direct à l'Admin.
 */
async function journaler(db, {
  idJeu,
  categorie,
  action,
  message,
  idJoueur = null,
  idActeur = null,
  visibleDetective = false,
  conseilNumero = null,
}) {
  const result = await query(
    db,
    `INSERT INTO journal_partie (id_jeu, categorie, action, id_joueur, id_acteur, message, visible_detective, conseil_numero)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [idJeu, categorie, action, idJoueur, idActeur, message, visibleDetective ? 1 : 0, conseilNumero]
  );
  const entree = await chargerEntree(db, result.insertId);
  emitEntreeJournal(entree);
  return entree;
}

/**
 * Journalise une mort (masquée au Détective jusqu'à la fin du Conseil).
 */
async function journalerMort(db, idJeu, idVictime, action, options = {}) {
  const { idActeur = null } = options;
  const nomVictime = await nomJoueur(db, idVictime);
  const libelle = LIBELLES_CAUSE_MORT[action] || LIBELLES_CAUSE_MORT['mort:inconnue'];
  let message = `${nomVictime} — ${libelle}`;

  if (idActeur) {
    const nomActeur = await nomJoueur(db, idActeur);
    message = `${nomVictime} — ${libelle} (par ${nomActeur})`;
  }

  return journaler(db, {
    idJeu,
    categorie: 'mort',
    action,
    idJoueur: idVictime,
    idActeur,
    message,
    visibleDetective: false,
  });
}

/** Rend visibles au Détective les morts non révélées, rattachées au Conseil qui vient de se terminer. */
async function revelerMortsPourDetective(db, idJeu, conseilNumero) {
  await query(
    db,
    'UPDATE journal_partie SET visible_detective = 1, conseil_numero = ? WHERE id_jeu = ? AND categorie = \'mort\' AND visible_detective = 0',
    [conseilNumero, idJeu]
  );
}

/** Rattache au Conseil terminé les entrées sabotage/vote encore sans numéro. */
async function rattacherEntreesPeriodeDetective(db, idJeu, conseilNumero, heureDebut) {
  const params = heureDebut
    ? [conseilNumero, idJeu, heureDebut]
    : [conseilNumero, idJeu];
  const filtreHeure = heureDebut ? ' AND heure > ?' : '';
  await query(
    db,
    `UPDATE journal_partie SET conseil_numero = ?
     WHERE id_jeu = ? AND conseil_numero IS NULL
       AND categorie IN ('sabotage', 'cameras', 'vote')${filtreHeure}`,
    params
  );
}

async function listerJournalPartie(idJeu, limit = 300) {
  const db = getDb();
  const rows = await query(
    db,
    `SELECT j.id, j.id_jeu, j.categorie, j.action, j.id_joueur, j.id_acteur,
            j.message, j.visible_detective, j.conseil_numero, j.heure,
            sj.nom AS nom_joueur, sa.nom AS nom_acteur
     FROM journal_partie j
     LEFT JOIN joueurs sj ON sj.id = j.id_joueur
     LEFT JOIN joueurs sa ON sa.id = j.id_acteur
     WHERE j.id_jeu = ?
     ORDER BY j.heure DESC, j.id DESC
     LIMIT ?`,
    [idJeu, limit]
  );
  return rows;
}

async function listerMortsDetective(idJeu) {
  const db = getDb();
  const rows = await query(
    db,
    `SELECT j.id, j.action, j.heure, sj.nom AS nom
     FROM journal_partie j
     JOIN joueurs sj ON sj.id = j.id_joueur
     WHERE j.id_jeu = ? AND j.categorie = 'mort' AND j.visible_detective = 1
     ORDER BY j.heure ASC`,
    [idJeu]
  );
  return rows.map((row) => ({
    id: row.id,
    nom: row.nom,
    heure: row.heure,
    cause: LIBELLES_CAUSE_MORT[row.action] || LIBELLES_CAUSE_MORT['mort:inconnue'],
  }));
}

module.exports = {
  LIBELLES_CAUSE_MORT,
  journaler,
  journalerMort,
  revelerMortsPourDetective,
  rattacherEntreesPeriodeDetective,
  listerJournalPartie,
  listerMortsDetective,
  nomJoueur,
};
