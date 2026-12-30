const { getDb } = require('../config/database');
const { getIO } = require('../sockets');
const { query } = require('../utils/db.util');

/**
 * Construit la liste de TOUS les joueurs d'une partie avec leur état RÉEL (`etat`,
 * jamais `etat_affiche`) — c'est la donnée affichée dans la modale "Outils" du
 * Médecin (Monitoring), qui voit les morts en direct contrairement au Projecteur.
 */
async function construireVueMedecin(idJeu) {
  const db = getDb();
  const rows = await query(
    db,
    `SELECT j.id, j.nom, j.photo, p.etat
     FROM participation_jeu p
     JOIN joueurs j ON j.id = p.id_joueur
     WHERE p.id_jeu = ?
     ORDER BY j.nom ASC`,
    [idJeu]
  );
  return rows;
}

/**
 * Notifie en direct tous les joueurs ayant le rôle "medecin" pour cette partie
 * (mise à jour de leur modale "Outils" déjà ouverte ou non) — appelé après CHAQUE
 * changement d'état réel d'un joueur (kill Imposteur, élimination admin, éjection
 * au Conseil). Les autres joueurs et le Projecteur ne reçoivent jamais cet événement.
 */
async function notifierMedecins(idJeu) {
  const db = getDb();
  const jeuRows = await query(
    db,
    'SELECT en_conseil, sabotage_actif FROM jeu WHERE id = ? LIMIT 1',
    [idJeu]
  );
  if (jeuRows.length === 0 || jeuRows[0].en_conseil || jeuRows[0].sabotage_actif) return;

  const medecins = await query(
    db,
    "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND role = 'medecin'",
    [idJeu]
  );
  if (medecins.length === 0) return;

  const joueurs = await construireVueMedecin(idJeu);
  const io = getIO();
  medecins.forEach(({ id_joueur: idMedecin }) => {
    io.to(`player:${idMedecin}`).emit('medecin:etat-joueurs', { id_jeu: Number(idJeu), joueurs });
    io.to(`player:${idMedecin}`).emit('medecin:alerte-mort', {
      id_jeu: Number(idJeu),
      message: 'Un joueur vient d\'être éliminé.',
    });
  });
}

module.exports = { construireVueMedecin, notifierMedecins };
