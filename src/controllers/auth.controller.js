const { getDb } = require('../config/database');

function login(req, res) {
  const { nom, mdp, est_borne_fixe } = req.body;

  if (!nom || !mdp) {
    return res.status(400).json({
      success: false,
      message: 'Nom et mot de passe requis.',
    });
  }

  const db = getDb();

  db.query(
    'SELECT id, nom, photo, Admin FROM joueurs WHERE nom = ? AND mdp = ?',
    [nom.trim(), mdp],
    (err, results) => {
      if (err) {
        return res.status(500).json({ success: false, message: 'Erreur serveur' });
      }

      if (results.length === 0) {
        return res.status(401).json({
          success: false,
          message: 'Nom ou mot de passe incorrect.',
        });
      }

      const joueur = results[0];

      req.session.joueur = {
        id: joueur.id,
        nom: joueur.nom,
        photo: joueur.photo,
        Admin: joueur.Admin,
        est_borne_fixe: est_borne_fixe === true,
      };

      res.json({
        success: true,
        Admin: joueur.Admin,
        redirect: joueur.Admin === 1 ? '/admin' : '/joueur',
      });
    }
  );
}

function logout(req, res) {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ success: false, message: 'Erreur lors de la déconnexion' });
    }
    res.clearCookie('connect.sid');
    res.json({ success: true });
  });
}

function me(req, res) {
  if (!req.session.joueur) {
    return res.status(401).json({ authenticated: false });
  }

  res.json({
    authenticated: true,
    joueur: req.session.joueur,
  });
}

module.exports = { login, logout, me };
