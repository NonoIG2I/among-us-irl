const { query } = require('../utils/db.util');
const { getIO } = require('../sockets');

const COLONNES_REGLES = `
  duree_conseil_minutes, duree_sabotage_minutes,
  max_sabotages_partie, max_sabotages_entre_conseils, max_kills_entre_conseils,
  cooldown_kill_minutes, cooldown_cameras_minutes, cooldown_sabotage_minutes,
  max_brouillages_cameras_partie, max_brouillages_cameras_entre_conseils,
  max_reparations_sabotage_ingenieur, max_recharges_cameras_ingenieur,
  conseil_debut_at, sabotage_debut_at, dernier_sabotage_at,
  nb_sabotages_partie, nb_sabotages_depuis_conseil,
  sabotage_actif, brouillage_cameras
`;

/**
 * Charge les règles de temps/limites d'une partie.
 */
async function chargerReglesJeu(db, idJeu) {
  const rows = await query(db, `SELECT ${COLONNES_REGLES} FROM jeu WHERE id = ?`, [idJeu]);
  return rows.length > 0 ? rows[0] : null;
}

function secondesRestantesDepuis(debutAt, dureeMinutes) {
  if (!debutAt || !dureeMinutes) return null;
  const finMs = new Date(debutAt).getTime() + Number(dureeMinutes) * 60 * 1000;
  return Math.max(0, Math.floor((finMs - Date.now()) / 1000));
}

function secondesCooldownRestantes(dernierAt, cooldownMinutes) {
  if (!dernierAt || !cooldownMinutes) return 0;
  const finMs = new Date(dernierAt).getTime() + Number(cooldownMinutes) * 60 * 1000;
  return Math.max(0, Math.floor((finMs - Date.now()) / 1000));
}

/**
 * Évalue la disponibilité du KILL pour un imposteur donné.
 */
function evaluerKill(regles, participation) {
  const killsRestants = Math.max(
    0,
    Number(regles.max_kills_entre_conseils) - Number(participation.nb_kills_depuis_conseil || 0)
  );
  const cooldownRestant = secondesCooldownRestantes(
    participation.dernier_kill_at,
    regles.cooldown_kill_minutes
  );

  if (killsRestants <= 0) {
    return {
      disponible: false,
      message: 'Limite de kills atteinte avant le prochain Conseil.',
      kills_restants: 0,
      cooldown_restant_sec: cooldownRestant,
    };
  }
  if (cooldownRestant > 0) {
    return {
      disponible: false,
      message: 'Cooldown kill en cours.',
      kills_restants: killsRestants,
      cooldown_restant_sec: cooldownRestant,
    };
  }
  return {
    disponible: true,
    message: null,
    kills_restants: killsRestants,
    cooldown_restant_sec: 0,
  };
}

/**
 * Évalue la disponibilité du Sabotage pour l'équipe imposteurs (quota global à la partie).
 */
function evaluerSabotage(regles) {
  const restantsPartie = Math.max(
    0,
    Number(regles.max_sabotages_partie) - Number(regles.nb_sabotages_partie || 0)
  );
  const restantsEntreConseils = Math.max(
    0,
    Number(regles.max_sabotages_entre_conseils) - Number(regles.nb_sabotages_depuis_conseil || 0)
  );
  const cooldownRestant = secondesCooldownRestantes(
    regles.dernier_sabotage_at,
    regles.cooldown_sabotage_minutes
  );

  if (regles.sabotage_actif) {
    return {
      disponible: false,
      message: 'Un sabotage est déjà en cours.',
      sabotages_restants_partie: restantsPartie,
      sabotages_restants_entre_conseils: restantsEntreConseils,
      cooldown_restant_sec: cooldownRestant,
    };
  }
  if (cooldownRestant > 0) {
    return {
      disponible: false,
      message: 'Cooldown sabotage en cours.',
      sabotages_restants_partie: restantsPartie,
      sabotages_restants_entre_conseils: restantsEntreConseils,
      cooldown_restant_sec: cooldownRestant,
    };
  }
  if (restantsPartie <= 0) {
    return {
      disponible: false,
      message: 'Limite de sabotages atteinte pour cette partie.',
      sabotages_restants_partie: 0,
      sabotages_restants_entre_conseils: restantsEntreConseils,
      cooldown_restant_sec: 0,
    };
  }
  if (restantsEntreConseils <= 0) {
    return {
      disponible: false,
      message: 'Limite de sabotages atteinte avant le prochain Conseil.',
      sabotages_restants_partie: restantsPartie,
      sabotages_restants_entre_conseils: 0,
      cooldown_restant_sec: 0,
    };
  }
  return {
    disponible: true,
    message: null,
    sabotages_restants_partie: restantsPartie,
    sabotages_restants_entre_conseils: restantsEntreConseils,
    cooldown_restant_sec: 0,
  };
}

/**
 * Évalue la disponibilité du brouillage caméras pour un imposteur donné.
 * Pendant un Sabotage, les caméras sont déjà coupées automatiquement.
 */
function evaluerCameras(regles, participation) {
  const restantsPartie = Math.max(
    0,
    Number(regles.max_brouillages_cameras_partie) - Number(participation.nb_brouillages_cameras_partie || 0)
  );
  const restantsEntreConseils = Math.max(
    0,
    Number(regles.max_brouillages_cameras_entre_conseils) - Number(participation.nb_brouillages_cameras_depuis_conseil || 0)
  );
  const cooldownRestant = secondesCooldownRestantes(
    participation.dernier_brouillage_cameras_at,
    regles.cooldown_cameras_minutes
  );

  if (regles.sabotage_actif) {
    return {
      disponible: false,
      message: 'Caméras déjà coupées par le Sabotage en cours.',
      brouillages_restants_partie: restantsPartie,
      brouillages_restants_entre_conseils: restantsEntreConseils,
      cooldown_restant_sec: 0,
    };
  }

  if (regles.brouillage_cameras) {
    return {
      disponible: false,
      message: 'Les caméras sont déjà brouillées.',
      brouillages_restants_partie: restantsPartie,
      brouillages_restants_entre_conseils: restantsEntreConseils,
      cooldown_restant_sec: cooldownRestant,
    };
  }
  if (restantsPartie <= 0) {
    return {
      disponible: false,
      message: 'Limite de brouillages caméras atteinte pour cette partie.',
      brouillages_restants_partie: 0,
      brouillages_restants_entre_conseils: restantsEntreConseils,
      cooldown_restant_sec: cooldownRestant,
    };
  }
  if (restantsEntreConseils <= 0) {
    return {
      disponible: false,
      message: 'Limite de brouillages caméras atteinte avant le prochain Conseil.',
      brouillages_restants_partie: restantsPartie,
      brouillages_restants_entre_conseils: 0,
      cooldown_restant_sec: cooldownRestant,
    };
  }
  if (cooldownRestant > 0) {
    return {
      disponible: false,
      message: 'Cooldown brouillage caméras en cours.',
      brouillages_restants_partie: restantsPartie,
      brouillages_restants_entre_conseils: restantsEntreConseils,
      cooldown_restant_sec: cooldownRestant,
    };
  }
  return {
    disponible: true,
    message: null,
    brouillages_restants_partie: restantsPartie,
    brouillages_restants_entre_conseils: restantsEntreConseils,
    cooldown_restant_sec: 0,
  };
}

/**
 * Évalue la résolution de Sabotage par l'Ingénieur (quota par partie).
 */
function evaluerIngenieurSabotage(regles, participation) {
  const restants = Math.max(
    0,
    Number(regles.max_reparations_sabotage_ingenieur) - Number(participation.nb_reparations_sabotage_ingenieur || 0)
  );

  if (!regles.sabotage_actif) {
    return {
      disponible: false,
      message: 'Aucun Sabotage en cours.',
      reparations_restants: restants,
    };
  }
  if (restants <= 0) {
    return {
      disponible: false,
      message: 'Plus de réparation de Sabotage disponible cette partie.',
      reparations_restants: 0,
    };
  }
  return {
    disponible: true,
    message: null,
    reparations_restants: restants,
  };
}

/**
 * Évalue la réparation des caméras par l'Ingénieur (recharges par partie, hors Sabotage).
 */
function evaluerIngenieurCameras(regles, participation) {
  const rechargesRestantes = Math.max(
    0,
    Number(regles.max_recharges_cameras_ingenieur) - Number(participation.nb_recharges_cameras_utilisees || 0)
  );

  if (regles.sabotage_actif) {
    return {
      disponible: false,
      message: 'Pendant un Sabotage, seule la réparation du Sabotage est possible.',
      recharges_restants: rechargesRestantes,
    };
  }
  if (!regles.brouillage_cameras) {
    return {
      disponible: false,
      message: 'Les caméras ne sont pas brouillées.',
      recharges_restants: rechargesRestantes,
    };
  }
  if (rechargesRestantes <= 0) {
    return {
      disponible: false,
      message: 'Plus de recharge caméra disponible cette partie.',
      recharges_restants: 0,
    };
  }
  return {
    disponible: true,
    message: null,
    recharges_restants: rechargesRestantes,
  };
}

/**
 * Construit l'objet `limites` renvoyé à l'interface Ingénieur.
 */
function construireLimitesIngenieur(regles, participation) {
  return {
    sabotage: evaluerIngenieurSabotage(regles, participation),
    cameras: evaluerIngenieurCameras(regles, participation),
  };
}

/**
 * Active un Sabotage : coupe aussi les caméras automatiquement.
 * Utilisé par l'animateur (sans consommer le quota d'équipe).
 */
async function activerSabotage(db, idJeu) {
  await query(
    db,
    'UPDATE jeu SET sabotage_actif = 1, sabotage_debut_at = NOW(), brouillage_cameras = 1 WHERE id = ?',
    [idJeu]
  );
  return {
    sabotage_actif: true,
    sabotage_debut_at: new Date().toISOString(),
    brouillage_cameras: true,
  };
}

/**
 * Active un Sabotage déclenché par un Imposteur : compte sur le quota d'équipe.
 */
async function activerSabotageParImposteur(db, idJeu) {
  await query(
    db,
    `UPDATE jeu SET
      sabotage_actif = 1,
      sabotage_debut_at = NOW(),
      brouillage_cameras = 1,
      nb_sabotages_partie = nb_sabotages_partie + 1,
      nb_sabotages_depuis_conseil = nb_sabotages_depuis_conseil + 1,
      dernier_sabotage_at = NOW()
     WHERE id = ?`,
    [idJeu]
  );
  return {
    sabotage_actif: true,
    sabotage_debut_at: new Date().toISOString(),
    brouillage_cameras: true,
  };
}

/**
 * Résout un Sabotage : rétablit aussi les caméras (coupées par le Sabotage).
 */
async function desactiverSabotage(db, idJeu) {
  await query(
    db,
    'UPDATE jeu SET sabotage_actif = 0, sabotage_debut_at = NULL, brouillage_cameras = 0, poste_reparation_cameras_actif = NULL WHERE id = ?',
    [idJeu]
  );
  return {
    sabotage_actif: false,
    sabotage_debut_at: null,
    brouillage_cameras: false,
  };
}

/**
 * Construit l'objet `limites` renvoyé à l'interface Imposteur.
 */
function construireLimitesImposteur(regles, participation) {
  return {
    kill: evaluerKill(regles, participation),
    sabotage: evaluerSabotage(regles),
    cameras: evaluerCameras(regles, participation),
  };
}

/**
 * Charge limites, alliés et cibles d'un Imposteur vivant (même structure que `/api/player/state`).
 */
async function chargerDonneesSyncImposteur(db, idJeu, idImposteur, options = {}) {
  const { inclureCibles = false } = options;
  const regles = await chargerReglesJeu(db, idJeu);
  if (!regles) return null;

  const rows = await query(
    db,
    `SELECT nb_kills_depuis_conseil, dernier_kill_at,
            nb_brouillages_cameras_partie, nb_brouillages_cameras_depuis_conseil,
            dernier_brouillage_cameras_at, nb_recharges_cameras_utilisees
     FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?`,
    [idJeu, idImposteur]
  );
  if (rows.length === 0) return null;

  const payload = {
    id_jeu: Number(idJeu),
    limites: construireLimitesImposteur(regles, rows[0]),
  };

  if (inclureCibles) {
    const [allies, cibles] = await Promise.all([
      query(
        db,
        `SELECT j.id, j.nom, j.photo, p.etat
         FROM participation_jeu p
         JOIN joueurs j ON j.id = p.id_joueur
         WHERE p.id_jeu = ? AND p.role = 'imposteur' AND p.id_joueur != ?
         ORDER BY j.nom ASC`,
        [idJeu, idImposteur]
      ),
      query(
        db,
        `SELECT j.id, j.nom, j.photo
         FROM participation_jeu p
         JOIN joueurs j ON j.id = p.id_joueur
         WHERE p.id_jeu = ? AND p.role != 'imposteur' AND p.etat = 'en vie'
         ORDER BY j.nom ASC`,
        [idJeu]
      ),
    ]);
    payload.allies = allies;
    payload.cibles = cibles;
  }

  return payload;
}

/**
 * Pousse limites (et optionnellement cibles/alliés) sur le téléphone d'un Imposteur.
 */
async function notifierSyncImposteur(db, idJeu, idImposteur, options = {}) {
  const payload = await chargerDonneesSyncImposteur(db, idJeu, idImposteur, options);
  if (!payload) return;
  getIO().to(`player:${idImposteur}`).emit('player:limites-updated', payload);
}

/**
 * Pousse les limites à jour sur le téléphone d'un Imposteur (ex. Kill comptabilisé
 * via signalement d'une victime, sans rechargement de page).
 */
async function notifierLimitesImposteur(db, idJeu, idImposteur) {
  await notifierSyncImposteur(db, idJeu, idImposteur);
}

/**
 * Synchronise tous les Imposteurs vivants d'une partie (limites + cibles si demandé).
 * Évite un rechargement manuel après Kill, Sabotage ou brouillage caméras.
 */
async function notifierTousImposteursVivants(db, idJeu, options = {}) {
  const rows = await query(
    db,
    "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND role = 'imposteur' AND etat = 'en vie'",
    [idJeu]
  );
  for (const row of rows) {
    await notifierSyncImposteur(db, idJeu, row.id_joueur, options);
  }
}

/**
 * Réinitialise les compteurs « entre Conseils » (kills par imposteur, sabotages d'équipe).
 */
async function reinitialiserCompteursEntreConseils(db, idJeu) {
  await Promise.all([
    query(db, 'UPDATE jeu SET nb_sabotages_depuis_conseil = 0 WHERE id = ?', [idJeu]),
    query(db, 'UPDATE participation_jeu SET nb_kills_depuis_conseil = 0, nb_brouillages_cameras_depuis_conseil = 0 WHERE id_jeu = ?', [idJeu]),
  ]);
}

/**
 * Charge les limites Ingénieur pour synchronisation temps réel.
 */
async function chargerDonneesSyncIngenieur(db, idJeu, idIngenieur) {
  const regles = await chargerReglesJeu(db, idJeu);
  if (!regles) return null;

  const rows = await query(
    db,
    `SELECT nb_reparations_sabotage_ingenieur, nb_recharges_cameras_utilisees
     FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?`,
    [idJeu, idIngenieur]
  );
  if (rows.length === 0) return null;

  return {
    id_jeu: Number(idJeu),
    limites_ingenieur: construireLimitesIngenieur(regles, rows[0]),
  };
}

/**
 * Pousse les limites à jour sur le téléphone d'un Ingénieur vivant.
 */
async function notifierSyncIngenieur(db, idJeu, idIngenieur) {
  const payload = await chargerDonneesSyncIngenieur(db, idJeu, idIngenieur);
  if (!payload) return;
  getIO().to(`player:${idIngenieur}`).emit('player:limites-ingenieur-updated', payload);
}

/**
 * Synchronise tous les Ingénieurs vivants (évite un rechargement après réparation).
 */
async function notifierIngenieursVivants(db, idJeu) {
  const rows = await query(
    db,
    "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND role = 'ingenieur' AND etat = 'en vie'",
    [idJeu]
  );
  for (const row of rows) {
    await notifierSyncIngenieur(db, idJeu, row.id_joueur);
  }
}

/**
 * Timestamps et durées utiles aux décomptes côté client (indicatifs).
 */
function construireTempsIndicatifs(regles) {
  return {
    duree_conseil_minutes: Number(regles.duree_conseil_minutes),
    duree_sabotage_minutes: Number(regles.duree_sabotage_minutes),
    conseil_debut_at: regles.conseil_debut_at || null,
    sabotage_debut_at: regles.sabotage_actif ? (regles.sabotage_debut_at || null) : null,
    conseil_restant_sec: regles.conseil_debut_at
      ? secondesRestantesDepuis(regles.conseil_debut_at, regles.duree_conseil_minutes)
      : null,
    sabotage_restant_sec: regles.sabotage_actif && regles.sabotage_debut_at
      ? secondesRestantesDepuis(regles.sabotage_debut_at, regles.duree_sabotage_minutes)
      : null,
  };
}

/** Champs modifiables en cours de partie via le dashboard admin. */
const CHAMPS_REGLES_MODIFIABLES = [
  'duree_conseil_minutes',
  'duree_sabotage_minutes',
  'cooldown_kill_minutes',
  'cooldown_cameras_minutes',
  'cooldown_sabotage_minutes',
  'max_sabotages_partie',
  'max_sabotages_entre_conseils',
  'max_kills_entre_conseils',
  'max_brouillages_cameras_partie',
  'max_brouillages_cameras_entre_conseils',
  'max_reparations_sabotage_ingenieur',
  'max_recharges_cameras_ingenieur',
];

/**
 * Vue complète des limites/cooldowns pour le panneau admin en direct.
 */
async function construireVueLimitesAdmin(db, idJeu) {
  const jeuRows = await query(
    db,
    `SELECT id, statut, en_conseil,
            duree_conseil_minutes, duree_sabotage_minutes,
            max_sabotages_partie, max_sabotages_entre_conseils, max_kills_entre_conseils,
            cooldown_kill_minutes, cooldown_cameras_minutes, cooldown_sabotage_minutes,
            max_brouillages_cameras_partie, max_brouillages_cameras_entre_conseils,
            max_reparations_sabotage_ingenieur, max_recharges_cameras_ingenieur,
            nb_sabotages_partie, nb_sabotages_depuis_conseil, dernier_sabotage_at,
            sabotage_actif, brouillage_cameras
     FROM jeu WHERE id = ?`,
    [idJeu]
  );
  if (jeuRows.length === 0) return null;

  const regles = jeuRows[0];
  const evalSabotage = evaluerSabotage(regles);

  const imposteurRows = await query(
    db,
    `SELECT p.id_joueur, p.etat, p.nb_kills_depuis_conseil, p.dernier_kill_at,
            p.nb_brouillages_cameras_partie, p.nb_brouillages_cameras_depuis_conseil,
            p.dernier_brouillage_cameras_at, j.nom
     FROM participation_jeu p
     JOIN joueurs j ON j.id = p.id_joueur
     WHERE p.id_jeu = ? AND p.role = 'imposteur'
     ORDER BY j.nom ASC`,
    [idJeu]
  );

  const ingenieurRows = await query(
    db,
    `SELECT p.id_joueur, p.etat, p.nb_reparations_sabotage_ingenieur,
            p.nb_recharges_cameras_utilisees, j.nom
     FROM participation_jeu p
     JOIN joueurs j ON j.id = p.id_joueur
     WHERE p.id_jeu = ? AND p.role = 'ingenieur'
     ORDER BY j.nom ASC`,
    [idJeu]
  );

  return {
    id_jeu: Number(idJeu),
    statut: regles.statut,
    en_conseil: !!regles.en_conseil,
    regles: {
      duree_conseil_minutes: Number(regles.duree_conseil_minutes),
      duree_sabotage_minutes: Number(regles.duree_sabotage_minutes),
      cooldown_kill_minutes: Number(regles.cooldown_kill_minutes),
      cooldown_cameras_minutes: Number(regles.cooldown_cameras_minutes),
      cooldown_sabotage_minutes: Number(regles.cooldown_sabotage_minutes),
      max_sabotages_partie: Number(regles.max_sabotages_partie),
      max_sabotages_entre_conseils: Number(regles.max_sabotages_entre_conseils),
      max_kills_entre_conseils: Number(regles.max_kills_entre_conseils),
      max_brouillages_cameras_partie: Number(regles.max_brouillages_cameras_partie),
      max_brouillages_cameras_entre_conseils: Number(regles.max_brouillages_cameras_entre_conseils),
      max_reparations_sabotage_ingenieur: Number(regles.max_reparations_sabotage_ingenieur),
      max_recharges_cameras_ingenieur: Number(regles.max_recharges_cameras_ingenieur),
    },
    equipe: {
      sabotage: evalSabotage,
      nb_sabotages_partie: Number(regles.nb_sabotages_partie || 0),
      nb_sabotages_depuis_conseil: Number(regles.nb_sabotages_depuis_conseil || 0),
      dernier_sabotage_at: regles.dernier_sabotage_at || null,
      sabotage_actif: !!regles.sabotage_actif,
      brouillage_cameras: !!regles.brouillage_cameras,
    },
    imposteurs: imposteurRows.map((row) => ({
      id_joueur: row.id_joueur,
      nom: row.nom,
      etat: row.etat,
      nb_kills_depuis_conseil: Number(row.nb_kills_depuis_conseil || 0),
      dernier_kill_at: row.dernier_kill_at || null,
      nb_brouillages_cameras_partie: Number(row.nb_brouillages_cameras_partie || 0),
      nb_brouillages_cameras_depuis_conseil: Number(row.nb_brouillages_cameras_depuis_conseil || 0),
      dernier_brouillage_cameras_at: row.dernier_brouillage_cameras_at || null,
      limites: construireLimitesImposteur(regles, row),
    })),
    ingenieurs: ingenieurRows.map((row) => ({
      id_joueur: row.id_joueur,
      nom: row.nom,
      etat: row.etat,
      nb_reparations_sabotage_ingenieur: Number(row.nb_reparations_sabotage_ingenieur || 0),
      nb_recharges_cameras_utilisees: Number(row.nb_recharges_cameras_utilisees || 0),
      limites_ingenieur: construireLimitesIngenieur(regles, row),
    })),
  };
}

/**
 * Met à jour les paramètres de temps/limites d'une partie en cours.
 */
async function mettreAJourReglesPartie(db, idJeu, champsBody) {
  const sets = [];
  const params = [];
  const dureesModifiees = { conseil: false, sabotage: false };

  for (const cle of CHAMPS_REGLES_MODIFIABLES) {
    if (champsBody[cle] === undefined) continue;
    const valeur = Number(champsBody[cle]);
    if (!Number.isInteger(valeur) || valeur < 0) {
      return { ok: false, message: `Paramètre invalide : ${cle}.` };
    }
    sets.push(`${cle} = ?`);
    params.push(valeur);
    if (cle === 'duree_conseil_minutes') dureesModifiees.conseil = true;
    if (cle === 'duree_sabotage_minutes') dureesModifiees.sabotage = true;
  }

  if (sets.length === 0) {
    return { ok: false, message: 'Aucun paramètre à modifier.' };
  }

  params.push(idJeu);
  await query(db, `UPDATE jeu SET ${sets.join(', ')} WHERE id = ? AND statut = 'en_cours'`, params);

  return { ok: true, dureesModifiees };
}

/**
 * Pousse les durées indicatives mises à jour sur tous les joueurs vivants.
 */
async function notifierReglesJeuJoueurs(db, idJeu) {
  const regles = await chargerReglesJeu(db, idJeu);
  if (!regles) return;

  const rows = await query(
    db,
    "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND etat = 'en vie'",
    [idJeu]
  );

  const payload = {
    id_jeu: Number(idJeu),
    duree_conseil_minutes: Number(regles.duree_conseil_minutes),
    duree_sabotage_minutes: Number(regles.duree_sabotage_minutes),
  };

  for (const row of rows) {
    getIO().to(`player:${row.id_joueur}`).emit('player:jeu-regles-updated', payload);
  }
}

/**
 * Synchronise téléphones imposteurs/ingénieurs (+ durées indicatives si besoin).
 */
async function synchroniserApresModificationLimites(db, idJeu, options = {}) {
  const { dureesModifiees = false, imposteurs = true, ingenieurs = true } = options;
  if (imposteurs) await notifierTousImposteursVivants(db, idJeu);
  if (ingenieurs) await notifierIngenieursVivants(db, idJeu);
  if (dureesModifiees) await notifierReglesJeuJoueurs(db, idJeu);
}

/** Types de reset autorisés depuis le dashboard admin. */
const TYPES_RESET_LIMITES = {
  cooldown_kill: {
    cible: 'imposteur',
    bloqueEnConseil: true,
    async executer(db, idJeu, idJoueur) {
      if (idJoueur) {
        await query(
          db,
          "UPDATE participation_jeu SET dernier_kill_at = NULL WHERE id_jeu = ? AND id_joueur = ? AND role = 'imposteur'",
          [idJeu, idJoueur]
        );
      } else {
        await query(
          db,
          "UPDATE participation_jeu SET dernier_kill_at = NULL WHERE id_jeu = ? AND role = 'imposteur'",
          [idJeu]
        );
      }
    },
    sync: { imposteurs: true },
  },
  cooldown_cameras: {
    cible: 'imposteur',
    async executer(db, idJeu, idJoueur) {
      if (idJoueur) {
        await query(
          db,
          "UPDATE participation_jeu SET dernier_brouillage_cameras_at = NULL WHERE id_jeu = ? AND id_joueur = ? AND role = 'imposteur'",
          [idJeu, idJoueur]
        );
      } else {
        await query(
          db,
          "UPDATE participation_jeu SET dernier_brouillage_cameras_at = NULL WHERE id_jeu = ? AND role = 'imposteur'",
          [idJeu]
        );
      }
    },
    sync: { imposteurs: true },
  },
  cooldown_sabotage: {
    cible: 'equipe',
    async executer(db, idJeu) {
      await query(db, 'UPDATE jeu SET dernier_sabotage_at = NULL WHERE id = ?', [idJeu]);
    },
    sync: { imposteurs: true },
  },
  quota_kills_conseil: {
    cible: 'imposteur',
    async executer(db, idJeu, idJoueur) {
      if (idJoueur) {
        await query(
          db,
          "UPDATE participation_jeu SET nb_kills_depuis_conseil = 0 WHERE id_jeu = ? AND id_joueur = ? AND role = 'imposteur'",
          [idJeu, idJoueur]
        );
      } else {
        await query(
          db,
          "UPDATE participation_jeu SET nb_kills_depuis_conseil = 0 WHERE id_jeu = ? AND role = 'imposteur'",
          [idJeu]
        );
      }
    },
    sync: { imposteurs: true },
  },
  quota_brouillages_conseil: {
    cible: 'imposteur',
    async executer(db, idJeu, idJoueur) {
      if (idJoueur) {
        await query(
          db,
          "UPDATE participation_jeu SET nb_brouillages_cameras_depuis_conseil = 0 WHERE id_jeu = ? AND id_joueur = ? AND role = 'imposteur'",
          [idJeu, idJoueur]
        );
      } else {
        await query(
          db,
          "UPDATE participation_jeu SET nb_brouillages_cameras_depuis_conseil = 0 WHERE id_jeu = ? AND role = 'imposteur'",
          [idJeu]
        );
      }
    },
    sync: { imposteurs: true },
  },
  quota_brouillages_partie: {
    cible: 'imposteur',
    async executer(db, idJeu, idJoueur) {
      if (idJoueur) {
        await query(
          db,
          "UPDATE participation_jeu SET nb_brouillages_cameras_partie = 0 WHERE id_jeu = ? AND id_joueur = ? AND role = 'imposteur'",
          [idJeu, idJoueur]
        );
      } else {
        await query(
          db,
          "UPDATE participation_jeu SET nb_brouillages_cameras_partie = 0 WHERE id_jeu = ? AND role = 'imposteur'",
          [idJeu]
        );
      }
    },
    sync: { imposteurs: true },
  },
  quota_sabotages_conseil: {
    cible: 'equipe',
    async executer(db, idJeu) {
      await query(db, 'UPDATE jeu SET nb_sabotages_depuis_conseil = 0 WHERE id = ?', [idJeu]);
    },
    sync: { imposteurs: true },
  },
  quota_sabotages_partie: {
    cible: 'equipe',
    async executer(db, idJeu) {
      await query(db, 'UPDATE jeu SET nb_sabotages_partie = 0 WHERE id = ?', [idJeu]);
    },
    sync: { imposteurs: true },
  },
  ingenier_reparations: {
    cible: 'ingenieur',
    async executer(db, idJeu, idJoueur) {
      if (idJoueur) {
        await query(
          db,
          "UPDATE participation_jeu SET nb_reparations_sabotage_ingenieur = 0 WHERE id_jeu = ? AND id_joueur = ? AND role = 'ingenieur'",
          [idJeu, idJoueur]
        );
      } else {
        await query(
          db,
          "UPDATE participation_jeu SET nb_reparations_sabotage_ingenieur = 0 WHERE id_jeu = ? AND role = 'ingenieur'",
          [idJeu]
        );
      }
    },
    sync: { ingenieurs: true },
  },
  ingenier_recharges: {
    cible: 'ingenieur',
    async executer(db, idJeu, idJoueur) {
      if (idJoueur) {
        await query(
          db,
          "UPDATE participation_jeu SET nb_recharges_cameras_utilisees = 0 WHERE id_jeu = ? AND id_joueur = ? AND role = 'ingenieur'",
          [idJeu, idJoueur]
        );
      } else {
        await query(
          db,
          "UPDATE participation_jeu SET nb_recharges_cameras_utilisees = 0 WHERE id_jeu = ? AND role = 'ingenieur'",
          [idJeu]
        );
      }
    },
    sync: { ingenieurs: true },
  },
  tous_cooldowns: {
    cible: 'mixte',
    bloqueEnConseil: true,
    async executer(db, idJeu) {
      await Promise.all([
        query(db, 'UPDATE jeu SET dernier_sabotage_at = NULL WHERE id = ?', [idJeu]),
        query(
          db,
          "UPDATE participation_jeu SET dernier_kill_at = NULL, dernier_brouillage_cameras_at = NULL WHERE id_jeu = ? AND role = 'imposteur'",
          [idJeu]
        ),
      ]);
    },
    sync: { imposteurs: true },
  },
  tous_quotas_conseil: {
    cible: 'mixte',
    async executer(db, idJeu) {
      await reinitialiserCompteursEntreConseils(db, idJeu);
    },
    sync: { imposteurs: true },
  },
};

/**
 * Exécute un reset de cooldown ou de quota depuis l'admin.
 */
async function executerResetLimites(db, idJeu, type, idJoueur, enConseil) {
  const config = TYPES_RESET_LIMITES[type];
  if (!config) {
    return { ok: false, message: 'Type de reset inconnu.' };
  }
  if (config.bloqueEnConseil && enConseil) {
    return { ok: false, message: 'Action indisponible pendant un Conseil.' };
  }
  if (idJoueur && config.cible === 'equipe') {
    return { ok: false, message: 'Ce reset s\'applique à toute l\'équipe, pas à un joueur.' };
  }
  if (!idJoueur && config.cible === 'ingenieur') {
    // Reset tous les ingénieurs : autorisé
  } else if (idJoueur && config.cible === 'ingenieur') {
    const rows = await query(
      db,
      "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ? AND role = 'ingenieur'",
      [idJeu, idJoueur]
    );
    if (rows.length === 0) {
      return { ok: false, message: 'Ce joueur n\'est pas Ingénieur dans cette partie.' };
    }
  } else if (idJoueur && config.cible === 'imposteur') {
    const rows = await query(
      db,
      "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ? AND role = 'imposteur'",
      [idJeu, idJoueur]
    );
    if (rows.length === 0) {
      return { ok: false, message: 'Ce joueur n\'est pas Imposteur dans cette partie.' };
    }
  }

  await config.executer(db, idJeu, idJoueur || null);
  return { ok: true, sync: config.sync || {} };
}

module.exports = {
  chargerReglesJeu,
  evaluerKill,
  evaluerSabotage,
  evaluerCameras,
  evaluerIngenieurSabotage,
  evaluerIngenieurCameras,
  construireLimitesImposteur,
  construireLimitesIngenieur,
  notifierLimitesImposteur,
  notifierTousImposteursVivants,
  notifierIngenieursVivants,
  activerSabotage,
  activerSabotageParImposteur,
  desactiverSabotage,
  reinitialiserCompteursEntreConseils,
  construireTempsIndicatifs,
  secondesRestantesDepuis,
  secondesCooldownRestantes,
  CHAMPS_REGLES_MODIFIABLES,
  construireVueLimitesAdmin,
  mettreAJourReglesPartie,
  synchroniserApresModificationLimites,
  executerResetLimites,
  TYPES_RESET_LIMITES,
};
