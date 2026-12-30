/**
 * Page ouverte après scan d'un QR de réparation caméras.
 * La session est vérifiée côté serveur avant d'afficher cette page ; si besoin,
 * redirection vers /?next=… pour se reconnecter puis revenir automatiquement.
 */
(function reparationCameraScan() {
  const card = document.getElementById('postes-scan-card');
  const iconEl = document.getElementById('postes-scan-icon');
  const titleEl = document.getElementById('postes-scan-title');
  const messageEl = document.getElementById('postes-scan-message');
  const linkEl = document.getElementById('postes-scan-link');

  const segments = window.location.pathname.split('/').filter(Boolean);
  const token = segments[segments.length - 1] || '';

  const fetchOpts = { credentials: 'same-origin' };

  function afficher(etat, icon, title, message) {
    card.classList.remove('postes-scan-card--ok', 'postes-scan-card--error', 'postes-scan-card--warn');
    if (etat) card.classList.add(`postes-scan-card--${etat}`);
    iconEl.textContent = icon;
    titleEl.textContent = title;
    messageEl.textContent = message;
    linkEl.hidden = false;
  }

  async function tenterReparation() {
    if (!token || token === 'camera') {
      afficher('error', '❌', 'QR invalide', 'Ce QR code ne correspond à aucun terminal connu.');
      return;
    }

    try {
      const res = await fetch('/api/player/cameras/reparer/scan', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 401) {
        const next = encodeURIComponent(window.location.pathname);
        window.location.replace(`/?next=${next}`);
        return;
      }

      if (res.ok && data.success) {
        afficher('ok', '✅', 'Caméras réparées !', data.poste
          ? `Signal rétabli via ${data.poste}.`
          : 'Le signal des caméras est rétabli.');
        linkEl.href = '/joueur';
        linkEl.textContent = 'Retour au jeu';
        return;
      }

      if (res.status === 403 && data.message?.includes('Mauvais terminal')) {
        afficher('error', '📍', 'Mauvais terminal', 'Ce n\'est pas le bon poste — continue la recherche dans le bâtiment.');
        linkEl.href = '/joueur';
        linkEl.textContent = 'Retour au jeu';
        return;
      }

      afficher('error', '❌', 'Réparation impossible', data.message || 'Action refusée pour le moment.');
      linkEl.href = '/joueur';
      linkEl.textContent = 'Retour au jeu';
    } catch (err) {
      console.error('[reparation-camera] Erreur :', err);
      afficher('error', '⚠️', 'Erreur réseau', 'Vérifie ta connexion WiFi et réessaie.');
      linkEl.href = '/joueur';
      linkEl.textContent = 'Retour au jeu';
    }
  }

  tenterReparation();
})();
