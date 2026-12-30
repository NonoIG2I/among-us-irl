/**
 * Utilitaires partagés pour les décomptes indicatifs (Conseil, Sabotage, cooldowns).
 */
function formaterDecompte(secondes) {
  const s = Math.max(0, Math.floor(Number(secondes) || 0));
  const min = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function calculerSecondesRestantes(debutAt, dureeMinutes) {
  if (!debutAt || !dureeMinutes) return null;
  const finMs = new Date(debutAt).getTime() + Number(dureeMinutes) * 60 * 1000;
  return Math.max(0, Math.floor((finMs - Date.now()) / 1000));
}

function calculerCooldownRestant(dernierAt, cooldownMinutes) {
  if (!dernierAt || !cooldownMinutes) return 0;
  const finMs = new Date(dernierAt).getTime() + Number(cooldownMinutes) * 60 * 1000;
  return Math.max(0, Math.floor((finMs - Date.now()) / 1000));
}

/**
 * Lance un intervalle qui met à jour un élément DOM chaque seconde.
 * Retourne une fonction `stop()` pour nettoyer.
 */
function demarrerDecompte(element, getSecondes, options = {}) {
  const { label = '', indicatif = false } = options;

  function rafraichir() {
    const sec = getSecondes();
    if (sec == null) {
      element.hidden = true;
      element.textContent = '';
      return;
    }
    const suffixe = indicatif ? ' (indicatif)' : '';
    element.hidden = false;
    element.textContent = label ? `${label} ${formaterDecompte(sec)}${suffixe}` : `${formaterDecompte(sec)}${suffixe}`;
  }

  rafraichir();
  const id = setInterval(rafraichir, 1000);
  return () => clearInterval(id);
}
