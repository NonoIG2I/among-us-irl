const { getDb } = require('../config/database');
const { query } = require('../utils/db.util');
const { listerJournalPartie } = require('../services/journal.service');

/**
 * GET /api/jeu/journal — Journal complet de la partie en cours (Admin).
 */
async function getJournalPartieEnCours(_req, res) {
  const db = getDb();
  try {
    const rows = await query(db, "SELECT id FROM jeu WHERE statut = 'en_cours' ORDER BY id DESC LIMIT 1");
    if (rows.length === 0) {
      return res.json({ success: true, id_jeu: null, entrees: [] });
    }
    const idJeu = rows[0].id;
    const entrees = await listerJournalPartie(idJeu);
    res.json({ success: true, id_jeu: idJeu, entrees });
  } catch (err) {
    console.error('[journal.controller] Erreur récupération journal :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * GET /api/jeu/:id/journal — Journal d'une partie (live ou archivée).
 */
async function getJournalPartieById(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(
      db,
      'SELECT id, nom, statut, resultat, date_partie FROM jeu WHERE id = ?',
      [id]
    );
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Partie introuvable.' });
    }

    const entrees = await listerJournalPartie(Number(id));
    res.json({
      success: true,
      id_jeu: Number(id),
      partie: jeuRows[0],
      entrees,
    });
  } catch (err) {
    console.error('[journal.controller] Erreur récupération journal archivé :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

module.exports = { getJournalPartieEnCours, getJournalPartieById };
