const { safeNextPath } = require('../utils/redirect.util');

/**
 * Redirige vers la page adaptée si l'utilisateur est déjà connecté.
 */
function redirectIfAuthenticated(req, res, next) {
  if (req.session.joueur) {
    const nextPath = safeNextPath(req.query.next);
    if (nextPath) {
      return res.redirect(nextPath);
    }
    const destination = req.session.joueur.Admin === 1 ? '/admin' : '/joueur';
    return res.redirect(destination);
  }
  next();
}

/**
 * Accès réservé aux joueurs (non-admin).
 */
function requirePlayer(req, res, next) {
  if (!req.session.joueur) {
    return res.redirect('/');
  }
  if (req.session.joueur.Admin === 1) {
    return res.redirect('/admin');
  }
  next();
}

/**
 * Accès réservé aux administrateurs.
 */
function requireAdmin(req, res, next) {
  if (!req.session.joueur) {
    return res.redirect('/');
  }
  if (req.session.joueur.Admin !== 1) {
    return res.redirect('/joueur');
  }
  next();
}

/**
 * Vérifie qu'une session API est active (pour les routes /api/*).
 */
function requireApiAuth(req, res, next) {
  if (!req.session.joueur) {
    return res.status(401).json({ success: false, message: 'Non authentifié' });
  }
  next();
}

/**
 * Vérifie qu'une session API active appartient à un administrateur
 * (pour les routes /api/* réservées à l'admin, ex. CRUD joueurs).
 */
function requireApiAdmin(req, res, next) {
  if (!req.session.joueur) {
    return res.status(401).json({ success: false, message: 'Non authentifié' });
  }
  if (req.session.joueur.Admin !== 1) {
    return res.status(403).json({ success: false, message: 'Accès réservé aux administrateurs' });
  }
  next();
}

module.exports = {
  redirectIfAuthenticated,
  requirePlayer,
  requireAdmin,
  requireApiAuth,
  requireApiAdmin,
};
