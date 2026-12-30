const { query } = require('../utils/db.util');

/**
 * Liste les postes de réparation actifs (QR fixes IRL).
 */
async function listerPostesActifs(db) {
  return query(
    db,
    'SELECT id, token, label FROM postes_reparation_cameras WHERE actif = 1 ORDER BY id ASC'
  );
}

/**
 * Tire au hasard un poste actif pour un brouillage caméras manuel.
 */
async function tirerPosteAleatoire(db) {
  const rows = await query(
    db,
    'SELECT id FROM postes_reparation_cameras WHERE actif = 1 ORDER BY RAND() LIMIT 1'
  );
  return rows.length > 0 ? Number(rows[0].id) : null;
}

/**
 * Active le brouillage caméras et assigne le poste de réparation requis.
 */
async function activerBrouillageCameras(db, idJeu) {
  const idPoste = await tirerPosteAleatoire(db);
  await query(
    db,
    `UPDATE jeu
     SET brouillage_cameras = 1,
         poste_reparation_cameras_actif = ?,
         dernier_brouillage_cameras_at = NOW()
     WHERE id = ?`,
    [idPoste, idJeu]
  );
  return idPoste;
}

/**
 * Répare les caméras (brouillage manuel) et efface le poste actif.
 */
async function desactiverBrouillageCameras(db, idJeu) {
  await query(
    db,
    'UPDATE jeu SET brouillage_cameras = 0, poste_reparation_cameras_actif = NULL WHERE id = ?',
    [idJeu]
  );
}

async function trouverPosteParToken(db, token) {
  const rows = await query(
    db,
    'SELECT id, token, label FROM postes_reparation_cameras WHERE token = ? AND actif = 1',
    [token]
  );
  return rows.length > 0 ? rows[0] : null;
}

async function chargerPosteActifPartie(db, idJeu) {
  const rows = await query(
    db,
    `SELECT pr.id, pr.token, pr.label
     FROM jeu j
     JOIN postes_reparation_cameras pr ON pr.id = j.poste_reparation_cameras_actif
     WHERE j.id = ?`,
    [idJeu]
  );
  return rows.length > 0 ? rows[0] : null;
}

module.exports = {
  listerPostesActifs,
  tirerPosteAleatoire,
  activerBrouillageCameras,
  desactiverBrouillageCameras,
  trouverPosteParToken,
  chargerPosteActifPartie,
};
