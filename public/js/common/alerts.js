/**
 * Alertes sonores, vibrations et notifications pour Among Us IRL.
 * Centralise le déblocage audio (politique autoplay mobile) et les retours haptiques.
 */
(function initAlertesJeu(global) {
  const STORAGE_KEY = 'amongus_alertes_debloquees';

  const VIBRATION = {
    sabotage: [200, 100, 200, 100, 200],
    council: [300, 150, 300],
    victoire: [150, 80, 150, 80, 150],
    mort: [120, 60, 120],
  };

  const NOTIFICATIONS = {
    sabotage: { title: '🚨 Sabotage en cours', body: 'Rends-toi au point de réparation !' },
    council: { title: '📢 Conseil en cours', body: 'La partie est suspendue pour un Conseil.' },
    victoire: { title: '🏆 Partie terminée', body: 'Consulte l\'écran pour le résultat.' },
  };

  let audioDebloque = sessionStorage.getItem(STORAGE_KEY) === '1';
  let titreOriginal = document.title;
  let bandeauEl = null;
  let btnActiverEl = null;
  let toastEl = null;

  function estDebloque() {
    return audioDebloque;
  }

  function masquerBandeau() {
    if (bandeauEl) bandeauEl.hidden = true;
  }

  function afficherBandeau() {
    if (bandeauEl && !audioDebloque) bandeauEl.hidden = false;
  }

  function demarrerDemandeNotifications() {
    if (!('Notification' in global)) return null;
    if (!global.isSecureContext) return null;
    if (Notification.permission !== 'default') return null;
    try {
      return Notification.requestPermission();
    } catch {
      return null;
    }
  }

  function afficherToastStatut(lignes) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'alertes-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.innerHTML = lignes.map((l) => `<p>${l}</p>`).join('');
    toastEl.hidden = false;
    clearTimeout(afficherToastStatut._timer);
    afficherToastStatut._timer = setTimeout(() => {
      toastEl.hidden = true;
    }, 5000);
  }

  function afficherStatutActivation() {
    const lignes = ['✅ Son et vibrations actifs'];

    if (!('Notification' in global)) {
      lignes.push('ℹ️ Notifications non supportées ici');
    } else if (!global.isSecureContext) {
      lignes.push('ℹ️ Notifications indisponibles en HTTP (normal sur le WiFi local)');
    } else if (Notification.permission === 'granted') {
      lignes.push('✅ Notifications activées');
    } else if (Notification.permission === 'denied') {
      lignes.push('ℹ️ Notifications refusées dans le navigateur');
    } else {
      lignes.push('ℹ️ Notifications non activées');
    }

    afficherToastStatut(lignes);
  }

  async function debloquer() {
    const promesseNotif = demarrerDemandeNotifications();

    if (audioDebloque) {
      masquerBandeau();
      if (promesseNotif) await promesseNotif.catch(() => {});
      afficherStatutActivation();
      return true;
    }

    try {
      const sonTest = new Audio('/audio/vote.mp3');
      sonTest.volume = 0.01;
      await sonTest.play();
      sonTest.pause();

      audioDebloque = true;
      sessionStorage.setItem(STORAGE_KEY, '1');
      masquerBandeau();

      if (promesseNotif) await promesseNotif.catch(() => {});
      afficherStatutActivation();
      return true;
    } catch {
      return false;
    }
  }

  function vibrer(type) {
    const pattern = VIBRATION[type] || VIBRATION.mort;
    if (navigator.vibrate) navigator.vibrate(pattern);
  }

  function notifier(type) {
    if (!('Notification' in global) || Notification.permission !== 'granted') return;
    const msg = NOTIFICATIONS[type];
    if (!msg) return;
    try {
      new Notification(msg.title, {
        body: msg.body,
        tag: `amongus-${type}`,
        renotify: true,
      });
    } catch {
      // Notifications non disponibles dans ce contexte.
    }
  }

  function mettreAJourTitre(type) {
    if (type === 'sabotage') document.title = '🚨 SABOTAGE — Among Us IRL';
    else if (type === 'council') document.title = '📢 CONSEIL — Among Us IRL';
  }

  function restaurerTitre() {
    document.title = titreOriginal;
  }

  function jouerAudio(audioEl, options = {}) {
    const { loop = false, type = 'sabotage', forcer = false } = options;
    if (!audioEl) return;

    const dejaEnLecture = !audioEl.paused && audioEl.currentTime > 0;
    if (!dejaEnLecture) {
      vibrer(type);
      notifier(type);
      mettreAJourTitre(type);
    }

    audioEl.loop = !!loop;
    if (!dejaEnLecture) audioEl.currentTime = 0;

    if (!audioDebloque && !forcer) return;

    audioEl.play().catch(() => {});
  }

  function arreterAudio(audioEl) {
    if (!audioEl) return;
    audioEl.pause();
    audioEl.currentTime = 0;
    audioEl.loop = false;
    restaurerTitre();
  }

  function reprendreSiActif(etat, audios = {}) {
    if (!audioDebloque || !etat) return;

    if (etat.en_conseil && etat.phase_conseil === 'appel' && audios.council) {
      jouerAudio(audios.council, { loop: true, type: 'council' });
    } else if (etat.sabotage_actif && audios.sabotage) {
      jouerAudio(audios.sabotage, { loop: true, type: 'sabotage' });
    } else {
      restaurerTitre();
    }
  }

  function init(options = {}) {
    titreOriginal = document.title;
    bandeauEl = options.bandeauId ? document.getElementById(options.bandeauId) : null;
    btnActiverEl = options.btnId ? document.getElementById(options.btnId) : null;

    if (btnActiverEl) {
      btnActiverEl.addEventListener('click', () => debloquer());
    }

    if (audioDebloque) {
      masquerBandeau();
    } else {
      afficherBandeau();
    }
  }

  global.AlertesJeu = {
    init,
    debloquer,
    estDebloque,
    jouerAudio,
    arreterAudio,
    vibrer,
    notifier,
    reprendreSiActif,
  };
})(window);
