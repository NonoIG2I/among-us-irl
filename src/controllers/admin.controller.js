const fs = require('fs');
const path = require('path');
const { getDb } = require('../config/database');
const { AVATARS_DIR } = require('../middlewares/upload.middleware');

const DEFAULT_AVATAR = 'default_avatar.png';

/**
 * Liste tous les joueurs (utilisé par l'onglet "Gestion des Joueurs").
 */
function listPlayers(_req, res) {
  const db = getDb();

  db.query('SELECT id, nom, mdp, photo, Admin FROM joueurs ORDER BY nom ASC', (err, results) => {
    if (err) {
      return res.status(500).json({ success: false, message: 'Erreur serveur' });
    }
    res.json({ success: true, joueurs: results });
  });
}

/**
 * Crée un joueur. Si aucune image n'est envoyée, utilise l'avatar par défaut.
 */
function createPlayer(req, res) {
  const { nom, mdp } = req.body;

  if (!nom || !nom.trim() || !mdp) {
    return res.status(400).json({ success: false, message: 'Nom et mot de passe requis.' });
  }

  const photo = req.file ? req.file.filename : DEFAULT_AVATAR;
  const db = getDb();

  db.query(
    'INSERT INTO joueurs (nom, mdp, photo, Admin) VALUES (?, ?, ?, 0)',
    [nom.trim(), mdp, photo],
    (err, result) => {
      if (err) {
        return res.status(500).json({ success: false, message: 'Erreur serveur' });
      }
      res.status(201).json({
        success: true,
        joueur: { id: result.insertId, nom: nom.trim(), mdp, photo, Admin: 0 },
      });
    }
  );
}

/**
 * Met à jour un joueur (nom, mot de passe, et éventuellement son avatar).
 * Si une nouvelle image est envoyée, l'ancienne (hors avatar par défaut) est supprimée du disque.
 */
function updatePlayer(req, res) {
  const { id } = req.params;
  const { nom, mdp } = req.body;

  if (!nom || !nom.trim() || !mdp) {
    return res.status(400).json({ success: false, message: 'Nom et mot de passe requis.' });
  }

  const db = getDb();

  db.query('SELECT photo FROM joueurs WHERE id = ?', [id], (err, rows) => {
    if (err) {
      return res.status(500).json({ success: false, message: 'Erreur serveur' });
    }
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Joueur introuvable' });
    }

    const ancienneAncrePhoto = rows[0].photo ? rows[0].photo.trim() : DEFAULT_AVATAR;
    const photo = req.file ? req.file.filename : ancienneAncrePhoto;

    db.query(
      'UPDATE joueurs SET nom = ?, mdp = ?, photo = ? WHERE id = ?',
      [nom.trim(), mdp, photo, id],
      (updateErr) => {
        if (updateErr) {
          return res.status(500).json({ success: false, message: 'Erreur serveur' });
        }

        // Nettoyage de l'ancien fichier si une nouvelle image a remplacé une image custom.
        if (req.file && ancienneAncrePhoto && ancienneAncrePhoto !== DEFAULT_AVATAR) {
          fs.unlink(path.join(AVATARS_DIR, ancienneAncrePhoto), () => {});
        }

        res.json({ success: true, joueur: { id: Number(id), nom: nom.trim(), mdp, photo } });
      }
    );
  });
}

/**
 * Supprime un joueur ainsi que son avatar custom (l'avatar par défaut n'est jamais supprimé).
 */
function deletePlayer(req, res) {
  const { id } = req.params;
  const db = getDb();

  db.query('SELECT photo FROM joueurs WHERE id = ?', [id], (err, rows) => {
    if (err) {
      return res.status(500).json({ success: false, message: 'Erreur serveur' });
    }
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Joueur introuvable' });
    }

    const photo = rows[0].photo ? rows[0].photo.trim() : DEFAULT_AVATAR;

    db.query('DELETE FROM joueurs WHERE id = ?', [id], (deleteErr) => {
      if (deleteErr) {
        return res.status(500).json({ success: false, message: 'Erreur serveur' });
      }

      if (photo && photo !== DEFAULT_AVATAR) {
        fs.unlink(path.join(AVATARS_DIR, photo), () => {});
      }

      res.json({ success: true });
    });
  });
}

module.exports = { listPlayers, createPlayer, updatePlayer, deletePlayer };
