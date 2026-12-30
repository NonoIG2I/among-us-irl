/**
 * Empêche le retour arrière navigateur en réécrivant l'historique.
 * Conforme au cahier des charges sécurité (section anti-back-button).
 */
(function preventBackNavigation() {
  history.pushState(null, null, location.href);

  window.addEventListener('popstate', () => {
    history.pushState(null, null, location.href);
  });
})();
