/**
 * Empêche la mise en cache des pages HTML pour bloquer le retour arrière navigateur.
 * Headers conformes au cahier des charges sécurité.
 */
function noCache(req, res, next) {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'Pragma': 'no-cache',
    'Expires': '0',
  });
  next();
}

module.exports = noCache;
