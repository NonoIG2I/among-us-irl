const { getDb } = require('../config/database');
const { getIO } = require('../sockets');
const { query } = require('../utils/db.util');
const { verifierEtDeclarerVictoire, declarerVictoireManuelle } = require('../services/victoire.service');
const { notifierMedecins } = require('../services/medecin.service');
const { journaler, revelerMortsPourDetective, rattacherEntreesPeriodeDetective, nomJoueur } = require('../services/journal.service');
const { notifierDetectives } = require('../services/detective.service');
const { reinitialiserCompteursEntreConseils, construireTempsIndicatifs, activerSabotage, desactiverSabotage, notifierTousImposteursVivants, notifierIngenieursVivants, construireVueLimitesAdmin, mettreAJourReglesPartie, synchroniserApresModificationLimites, executerResetLimites } = require('../services/limites.service');
const { activerBrouillageCameras, desactiverBrouillageCameras, chargerPosteActifPartie } = require('../services/postesReparation.service');
const {
  compterSlotsRolesSpeciaux,
  distribuerRolesAvecPaires,
  lierPairesAmoureux,
  synchroniserPairesAmoureux,
  appliquerMort,
  notifierMortsApresElimination,
} = require('../services/roles.service');

const ROLES_BASE = ['imposteur', 'crewmate'];
// Au-delà de ce nombre de combinaisons possibles, on ne les énumère plus toutes en mémoire
// (le tirage aléatoire pondéré suffit largement, la probabilité de collision devient négligeable).
const LIMITE_ENUMERATION_COMBINAISONS = 200000;

/**
 * Mélange un tableau (Fisher-Yates) sans muter l'original.
 */
function melangerTableau(tableau) {
  const copie = [...tableau];
  for (let i = copie.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copie[i], copie[j]] = [copie[j], copie[i]];
  }
  return copie;
}

/**
 * Calcule C(n, k) (nombre de combinaisons) en BigInt pour ne jamais déborder,
 * même avec beaucoup de missions sélectionnées.
 */
function compterCombinaisons(n, k) {
  if (k < 0 || k > n) return 0n;
  if (k === 0) return 1n;
  const kEffectif = Math.min(k, n - k);
  let numerateur = 1n;
  let denominateur = 1n;
  for (let i = 0; i < kEffectif; i += 1) {
    numerateur *= BigInt(n - i);
    denominateur *= BigInt(i + 1);
  }
  return numerateur / denominateur;
}

/**
 * Génère toutes les combinaisons de taille `k` parmi `elements` (backtracking).
 * N'est utilisé que lorsque le nombre total reste raisonnable (cf. LIMITE_ENUMERATION_COMBINAISONS).
 */
function genererCombinaisons(elements, k) {
  const resultats = [];
  const courante = [];

  function backtrack(depart) {
    if (courante.length === k) {
      resultats.push([...courante]);
      return;
    }
    for (let i = depart; i < elements.length; i += 1) {
      courante.push(elements[i]);
      backtrack(i + 1);
      courante.pop();
    }
  }

  backtrack(0);
  return resultats;
}

/**
 * Répartit aléatoirement les saboteurs et les rôles spéciaux uniques parmi les joueurs
 * sélectionnés. Délègue à `distribuerRolesAvecPaires` (gestion du couple d'amoureux).
 */
function distribuerRoles(joueursIds, nbSaboteurs, rolesSpeciauxNoms) {
  return distribuerRolesAvecPaires(joueursIds, nbSaboteurs, rolesSpeciauxNoms);
}

/**
 * Choisit, parmi les combinaisons non encore utilisées, celle dont la somme des compteurs
 * d'usage des missions est la plus faible (donc la plus "équitable"), avec un tirage
 * aléatoire parmi les meilleures candidates à égalité.
 */
function choisirCombinaisonEquitable(toutesCombinaisons, combinaisonsUtilisees, compteurUsage) {
  let meilleurScore = Infinity;
  let candidates = [];

  toutesCombinaisons.forEach((combinaison) => {
    const cle = JSON.stringify(combinaison);
    if (combinaisonsUtilisees.has(cle)) return;

    const score = combinaison.reduce((somme, id) => somme + compteurUsage.get(id), 0);
    if (score < meilleurScore) {
      meilleurScore = score;
      candidates = [combinaison];
    } else if (score === meilleurScore) {
      candidates.push(combinaison);
    }
  });

  return candidates[Math.floor(Math.random() * candidates.length)];
}

/**
 * Variante par tirage pondéré (sans énumération complète) : trie les missions par usage
 * croissant (en mélangeant aléatoirement les égalités), prend les `nbParJoueur` premières,
 * et retente si la combinaison obtenue a déjà été attribuée à un autre joueur.
 */
function choisirCombinaisonParTirage(missionsIds, nbParJoueur, compteurUsage, combinaisonsUtilisees) {
  const MAX_TENTATIVES = 500;

  for (let tentative = 0; tentative < MAX_TENTATIVES; tentative += 1) {
    const triees = [...missionsIds].sort((a, b) => {
      const diff = compteurUsage.get(a) - compteurUsage.get(b);
      return diff !== 0 ? diff : Math.random() - 0.5;
    });
    const combinaison = triees.slice(0, nbParJoueur).sort((a, b) => a - b);
    const cle = JSON.stringify(combinaison);

    if (!combinaisonsUtilisees.has(cle)) {
      return combinaison;
    }
  }

  throw new Error('IMPOSSIBLE_COMBINAISON_UNIQUE');
}

/**
 * Distribue les missions à chaque joueur en garantissant :
 * - l'équité (priorité aux missions les moins distribuées jusque-là) ;
 * - l'unicité (aucun joueur ne reçoit exactement la même combinaison qu'un autre).
 * Retourne une Map<id_joueur, id_missions[]> (missions triées par id).
 */
function distribuerMissions(missionsIds, nbParJoueur, joueursIds) {
  const totalCombinaisons = compterCombinaisons(missionsIds.length, nbParJoueur);
  if (totalCombinaisons < BigInt(joueursIds.length)) {
    const erreur = new Error('COMBINAISONS_INSUFFISANTES');
    erreur.totalCombinaisons = totalCombinaisons;
    throw erreur;
  }

  const compteurUsage = new Map(missionsIds.map((id) => [id, 0]));
  const combinaisonsUtilisees = new Set();
  const attribution = new Map();

  const utiliserEnumeration = totalCombinaisons <= BigInt(LIMITE_ENUMERATION_COMBINAISONS);
  const toutesCombinaisons = utiliserEnumeration ? genererCombinaisons(missionsIds, nbParJoueur) : null;

  joueursIds.forEach((idJoueur) => {
    const combinaison = utiliserEnumeration
      ? choisirCombinaisonEquitable(toutesCombinaisons, combinaisonsUtilisees, compteurUsage)
      : choisirCombinaisonParTirage(missionsIds, nbParJoueur, compteurUsage, combinaisonsUtilisees);

    combinaisonsUtilisees.add(JSON.stringify(combinaison));
    combinaison.forEach((idMission) => compteurUsage.set(idMission, compteurUsage.get(idMission) + 1));
    attribution.set(idJoueur, combinaison);
  });

  return attribution;
}

/**
 * Reconstruit l'état complet d'une partie (utilisé pour la réponse API et le Lobby).
 */
async function construirePartieComplete(db, idJeu) {
  const jeuRows = await query(
    db,
    'SELECT id, nom, statut, nb_saboteurs, nb_missions_par_joueur, date_partie, resultat FROM jeu WHERE id = ?',
    [idJeu]
  );
  if (jeuRows.length === 0) return null;

  const participants = await query(
    db,
    `SELECT p.id_joueur, p.role, p.etat, j.nom, j.photo
     FROM participation_jeu p
     JOIN joueurs j ON j.id = p.id_joueur
     WHERE p.id_jeu = ?
     ORDER BY j.nom ASC`,
    [idJeu]
  );

  const missions = await query(
    db,
    `SELECT d.id, d.titre, d.type_mission
     FROM selection_defis_partie s
     JOIN defis d ON d.id = s.id_defi
     WHERE s.id_jeu = ?
     ORDER BY d.titre ASC`,
    [idJeu]
  );

  const rolesSpeciaux = await query(
    db,
    `SELECT r.id, r.nom
     FROM selection_roles_partie sr
     JOIN roles r ON r.id = sr.id_role
     WHERE sr.id_jeu = ?`,
    [idJeu]
  );

  return { ...jeuRows[0], participants, missions, rolesSpeciaux };
}

/**
 * Reconstruit un objet JS à partir de la colonne JSON `defis.donnees` (mysql2 renvoie déjà
 * un objet, mais on sécurise le cas où elle serait renvoyée en chaîne).
 */
function parserDonnees(donnees) {
  if (!donnees) return {};
  if (typeof donnees === 'string') {
    try {
      return JSON.parse(donnees);
    } catch (e) {
      return {};
    }
  }
  return donnees;
}

/**
 * Reconstruit l'état du Tableau de bord Live d'une partie `en_cours` : infos partie +
 * un joueur par ligne avec sa progression (`missions_reussies`/`total_missions`), calculée
 * depuis `suivi_missions`.
 */
async function construireDashboard(db, idJeu) {
  const jeuRows = await query(
    db,
    `SELECT id, nom, statut, nb_saboteurs, nb_missions_par_joueur, date_partie,
            duree_conseil_minutes, duree_sabotage_minutes,
            max_sabotages_partie, max_sabotages_entre_conseils, max_kills_entre_conseils,
            cooldown_kill_minutes, cooldown_cameras_minutes,
            afficher_scores_conseil, en_conseil, phase_conseil, conseil_numero, sabotage_actif,
            brouillage_cameras, poste_reparation_cameras_actif, mode_jeu, mode_vote, resultat,
            conseil_debut_at, sabotage_debut_at, dernier_brouillage_cameras_at
     FROM jeu WHERE id = ?`,
    [idJeu]
  );
  if (jeuRows.length === 0) return null;

  const participants = await query(
    db,
    `SELECT p.id_joueur, p.role, p.etat, p.etat_affiche, j.nom, j.photo,
            COUNT(sm.id_defi) AS total_missions,
            COALESCE(SUM(CASE WHEN sm.est_reussie = 1 THEN 1 ELSE 0 END), 0) AS missions_reussies
     FROM participation_jeu p
     JOIN joueurs j ON j.id = p.id_joueur
     LEFT JOIN suivi_missions sm ON sm.id_jeu = p.id_jeu AND sm.id_joueur = p.id_joueur
     WHERE p.id_jeu = ?
     GROUP BY p.id_joueur, p.role, p.etat, p.etat_affiche, j.nom, j.photo
     ORDER BY j.nom ASC`,
    [idJeu]
  );

  const posteActif = await chargerPosteActifPartie(db, idJeu);

  return {
    ...jeuRows[0],
    ...construireTempsIndicatifs(jeuRows[0]),
    poste_reparation_actif: posteActif
      ? { id: posteActif.id, label: posteActif.label }
      : null,
    participants: participants.map((p) => ({
      ...p,
      total_missions: Number(p.total_missions),
      missions_reussies: Number(p.missions_reussies),
    })),
  };
}

/**
 * Identifie le joueur participant ayant appelé le Conseil en cours (signal / bouton
 * d'urgence). Ignore les appels Admin (acteur hors `participation_jeu`).
 */
async function trouverAppelantConseilCourant(db, idJeu) {
  const rows = await query(
    db,
    `SELECT j.id_acteur
     FROM journal_partie j
     INNER JOIN participation_jeu p ON p.id_joueur = j.id_acteur AND p.id_jeu = ?
     WHERE j.id_jeu = ? AND j.action = 'conseil:appele'
     ORDER BY j.heure DESC
     LIMIT 1`,
    [idJeu, idJeu]
  );
  return rows.length > 0 ? Number(rows[0].id_acteur) : null;
}

/**
 * Reconstruit la vue PROJECTEUR d'une partie `en_cours` : identique au Tableau de
 * bord Admin, SAUF que le champ `etat` de chaque participant provient de
 * `etat_affiche` (jamais `etat`) — c'est ce qui garantit que le Projecteur n'affiche
 * JAMAIS un mort en direct pendant la phase de jeu (cf. Refonte de l'affichage des
 * morts). `etat_affiche` n'est synchronisé sur `etat` qu'au Conseil (Phase 2).
 */
async function construireVueProjecteur(db, idJeu) {
  const dashboard = await construireDashboard(db, idJeu);
  if (!dashboard) return null;

  const vue = {
    ...dashboard,
    ...construireTempsIndicatifs(dashboard),
    participants: dashboard.participants.map((p) => ({
      ...p,
      etat: p.etat_affiche,
    })),
  };

  // Pendant le scrutin : liste des joueurs ayant déjà voté (sans révéler leur choix).
  if (vue.en_conseil && vue.mode_vote === 'vote' && vue.phase_conseil === 'vote') {
    const votantsRows = await query(
      db,
      'SELECT id_votant FROM votes_conseil WHERE id_jeu = ? AND conseil_numero = ?',
      [idJeu, vue.conseil_numero]
    );
    vue.votants_ids = votantsRows.map((r) => Number(r.id_votant));
  }

  if (vue.en_conseil) {
    vue.conseil_appelant_id = await trouverAppelantConseilCourant(db, idJeu);
  }

  return vue;
}

/**
 * Liste le catalogue des rôles (table `roles`), utilisé pour les rôles spéciaux
 * de la configuration et le menu déroulant du Lobby.
 */
async function listRoles(_req, res) {
  const db = getDb();
  try {
    const roles = await query(db, 'SELECT id, nom, description FROM roles ORDER BY id ASC');
    res.json({ success: true, roles });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Liste les parties enregistrées, filtrables par statut (`attente`, `en_cours`, `termine`).
 */
async function listParties(req, res) {
  const db = getDb();
  const statut = req.query.statut;

  try {
    let sql = `
      SELECT j.id, j.nom, j.statut, j.date_partie, j.resultat, j.nb_saboteurs,
             COUNT(p.id_joueur) AS nb_joueurs
      FROM jeu j
      LEFT JOIN participation_jeu p ON p.id_jeu = j.id
    `;
    const params = [];

    if (statut && ['attente', 'en_cours', 'termine'].includes(statut)) {
      sql += ' WHERE j.statut = ?';
      params.push(statut);
    }

    sql += ' GROUP BY j.id ORDER BY j.id DESC';

    const parties = await query(db, sql, params);
    res.json({ success: true, parties });
  } catch (err) {
    console.error('[jeu.controller] Erreur liste des parties :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Détail d'une partie (lobby ou historique).
 */
async function getPartieById(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const partie = await construirePartieComplete(db, Number(id));
    if (!partie) {
      return res.status(404).json({ success: false, message: 'Partie introuvable.' });
    }
    res.json({ success: true, partie });
  } catch (err) {
    console.error('[jeu.controller] Erreur récupération partie :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Renvoie la partie actuellement en attente (statut `attente`), s'il y en a une, afin
 * de restaurer la vue Lobby sans recharger la page à l'ouverture de l'onglet.
 */
async function getPartieEnAttente(_req, res) {
  const db = getDb();
  try {
    const rows = await query(db, "SELECT id FROM jeu WHERE statut = 'attente' ORDER BY id DESC LIMIT 1");
    if (rows.length === 0) {
      return res.json({ success: true, partie: null });
    }
    const partie = await construirePartieComplete(db, rows[0].id);
    res.json({ success: true, partie });
  } catch (err) {
    console.error('[jeu.controller] Erreur récupération partie en attente :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Crée une partie : valide la configuration, distribue rôles et missions, puis
 * enregistre le tout (`jeu`, `selection_defis_partie`, `selection_roles_partie`,
 * `participation_jeu`, `suivi_missions`).
 */
async function createPartie(req, res) {
  const db = getDb();

  try {
    const {
      nom: nomPartieBody,
      joueurs, missions, roles: rolesSpeciauxBody, nb_saboteurs, nb_missions_par_joueur, mode_vote,
      duree_conseil_minutes, duree_sabotage_minutes,
      max_sabotages_partie, max_sabotages_entre_conseils, max_kills_entre_conseils,
      cooldown_kill_minutes, cooldown_cameras_minutes, cooldown_sabotage_minutes,
      max_brouillages_cameras_partie, max_brouillages_cameras_entre_conseils,
      max_reparations_sabotage_ingenieur, max_recharges_cameras_ingenieur,
    } = req.body;

    const joueursIds = Array.isArray(joueurs)
      ? [...new Set(joueurs.map(Number))].filter((id) => Number.isInteger(id) && id > 0)
      : [];
    const missionsIds = Array.isArray(missions)
      ? [...new Set(missions.map(Number))].filter((id) => Number.isInteger(id) && id > 0)
      : [];
    const rolesSpeciauxIds = Array.isArray(rolesSpeciauxBody)
      ? [...new Set(rolesSpeciauxBody.map(Number))].filter((id) => Number.isInteger(id) && id > 0)
      : [];
    const nomPartie = String(nomPartieBody || '').trim().slice(0, 100) || null;
    const nbSaboteurs = Number(nb_saboteurs);
    const nbMissionsParJoueur = Number(nb_missions_par_joueur);
    // Choisi une seule fois, à la création : jamais modifiable en cours de partie
    // (cf. `views/admin/index.html` — option "Mode de Conseil").
    const modeVote = mode_vote === 'vote' ? 'vote' : 'manuel';

    const paramsTemps = {
      dureeConseil: Number(duree_conseil_minutes ?? 5),
      dureeSabotage: Number(duree_sabotage_minutes ?? 5),
      maxSabotagesPartie: Number(max_sabotages_partie ?? 3),
      maxSabotagesEntreConseils: Number(max_sabotages_entre_conseils ?? 1),
      maxKillsEntreConseils: Number(max_kills_entre_conseils ?? 2),
      cooldownKill: Number(cooldown_kill_minutes ?? 5),
      cooldownCameras: Number(cooldown_cameras_minutes ?? 10),
      cooldownSabotage: Number(cooldown_sabotage_minutes ?? 5),
      maxBrouillagesCamerasPartie: Number(max_brouillages_cameras_partie ?? 2),
      maxBrouillagesCamerasEntreConseils: Number(max_brouillages_cameras_entre_conseils ?? 1),
      maxReparationsSabotageIngenieur: Number(max_reparations_sabotage_ingenieur ?? 1),
      maxRechargesCamerasIngenieur: Number(max_recharges_cameras_ingenieur ?? 1),
    };

    const champsTemps = [
      ['duree_conseil_minutes', paramsTemps.dureeConseil],
      ['duree_sabotage_minutes', paramsTemps.dureeSabotage],
      ['max_sabotages_partie', paramsTemps.maxSabotagesPartie],
      ['max_sabotages_entre_conseils', paramsTemps.maxSabotagesEntreConseils],
      ['max_kills_entre_conseils', paramsTemps.maxKillsEntreConseils],
      ['cooldown_kill_minutes', paramsTemps.cooldownKill],
      ['cooldown_cameras_minutes', paramsTemps.cooldownCameras],
      ['cooldown_sabotage_minutes', paramsTemps.cooldownSabotage],
      ['max_brouillages_cameras_partie', paramsTemps.maxBrouillagesCamerasPartie],
      ['max_brouillages_cameras_entre_conseils', paramsTemps.maxBrouillagesCamerasEntreConseils],
      ['max_reparations_sabotage_ingenieur', paramsTemps.maxReparationsSabotageIngenieur],
      ['max_recharges_cameras_ingenieur', paramsTemps.maxRechargesCamerasIngenieur],
    ];
    for (const [label, valeur] of champsTemps) {
      if (!Number.isInteger(valeur) || valeur < 0) {
        return res.status(400).json({ success: false, message: `Paramètre invalide : ${label}.` });
      }
    }

    if (joueursIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Sélectionne au moins un joueur.' });
    }
    if (missionsIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Sélectionne au moins une mission.' });
    }
    if (!Number.isInteger(nbSaboteurs) || nbSaboteurs < 0) {
      return res.status(400).json({ success: false, message: 'Nombre de saboteurs invalide.' });
    }
    if (!Number.isInteger(nbMissionsParJoueur) || nbMissionsParJoueur < 1) {
      return res.status(400).json({ success: false, message: 'Nombre de missions par joueur invalide.' });
    }

    let rolesSpeciauxNoms = [];
    if (rolesSpeciauxIds.length > 0) {
      const rolesRows = await query(db, 'SELECT id, nom FROM roles WHERE id IN (?)', [rolesSpeciauxIds]);
      if (rolesRows.length !== rolesSpeciauxIds.length) {
        return res.status(400).json({ success: false, message: 'Rôle spécial invalide.' });
      }
      if (rolesRows.some((role) => ROLES_BASE.includes(role.nom))) {
        return res.status(400).json({
          success: false,
          message: 'Imposteur et crewmate ne sont pas des rôles spéciaux (ils sont gérés automatiquement).',
        });
      }
      rolesSpeciauxNoms = rolesRows.map((role) => role.nom);
    }

    const slotsSpeciaux = compterSlotsRolesSpeciaux(rolesSpeciauxNoms);
    if (nbSaboteurs + slotsSpeciaux > joueursIds.length) {
      return res.status(400).json({
        success: false,
        message: `Impossible d'attribuer ${nbSaboteurs} saboteur(s) et ${slotsSpeciaux} slot(s) de rôle(s) spécial(aux) à seulement ${joueursIds.length} joueur(s) sélectionné(s).`,
      });
    }

    const totalCombinaisons = compterCombinaisons(missionsIds.length, nbMissionsParJoueur);
    if (totalCombinaisons < BigInt(joueursIds.length)) {
      return res.status(400).json({
        success: false,
        message: `Pas assez de combinaisons de missions possibles : ${totalCombinaisons.toString()} combinaison(s) disponible(s) pour ${joueursIds.length} joueur(s) avec ${nbMissionsParJoueur} mission(s) chacun. Sélectionne plus de missions ou réduis le nombre de missions par joueur.`,
      });
    }

    const { attribution: attributionRoles, pairesAmoureux } = distribuerRoles(joueursIds, nbSaboteurs, rolesSpeciauxNoms);

    let attributionMissions;
    try {
      attributionMissions = distribuerMissions(missionsIds, nbMissionsParJoueur, joueursIds);
    } catch (err) {
      return res.status(400).json({
        success: false,
        message: 'Impossible de générer des combinaisons de missions uniques pour tous les joueurs avec cette configuration.',
      });
    }

    let idJeu;
    try {
      const resultatJeu = await query(
        db,
        `INSERT INTO jeu (
          nom, nb_saboteurs, nb_missions_par_joueur, mode_vote,
          duree_conseil_minutes, duree_sabotage_minutes,
          max_sabotages_partie, max_sabotages_entre_conseils, max_kills_entre_conseils,
          cooldown_kill_minutes, cooldown_cameras_minutes, cooldown_sabotage_minutes,
          max_brouillages_cameras_partie, max_brouillages_cameras_entre_conseils,
          max_reparations_sabotage_ingenieur, max_recharges_cameras_ingenieur,
          statut
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'attente')`,
        [
          nomPartie, nbSaboteurs, nbMissionsParJoueur, modeVote,
          paramsTemps.dureeConseil, paramsTemps.dureeSabotage,
          paramsTemps.maxSabotagesPartie, paramsTemps.maxSabotagesEntreConseils, paramsTemps.maxKillsEntreConseils,
          paramsTemps.cooldownKill, paramsTemps.cooldownCameras, paramsTemps.cooldownSabotage,
          paramsTemps.maxBrouillagesCamerasPartie, paramsTemps.maxBrouillagesCamerasEntreConseils,
          paramsTemps.maxReparationsSabotageIngenieur, paramsTemps.maxRechargesCamerasIngenieur,
        ]
      );
      idJeu = resultatJeu.insertId;

      await query(
        db,
        'INSERT INTO selection_defis_partie (id_jeu, id_defi) VALUES ?',
        [missionsIds.map((id) => [idJeu, id])]
      );

      if (rolesSpeciauxIds.length > 0) {
        await query(
          db,
          'INSERT INTO selection_roles_partie (id_jeu, id_role) VALUES ?',
          [rolesSpeciauxIds.map((id) => [idJeu, id])]
        );
      }

      await query(
        db,
        'INSERT INTO participation_jeu (id_jeu, id_joueur, role) VALUES ?',
        [joueursIds.map((id) => [idJeu, id, attributionRoles.get(id)])]
      );

      if (pairesAmoureux.length > 0) {
        await lierPairesAmoureux(db, idJeu, pairesAmoureux);
      }

      const suiviRows = [];
      attributionMissions.forEach((missionsJoueur, idJoueur) => {
        missionsJoueur.forEach((idDefi) => suiviRows.push([idJeu, idJoueur, idDefi]));
      });
      await query(db, 'INSERT INTO suivi_missions (id_jeu, id_joueur, id_defi) VALUES ?', [suiviRows]);
    } catch (err) {
      // Nettoyage best-effort : évite de laisser une partie "attente" à moitié construite.
      if (idJeu) {
        db.query('DELETE FROM jeu WHERE id = ?', [idJeu], () => {});
      }
      throw err;
    }

    const partie = await construirePartieComplete(db, idJeu);
    res.status(201).json({ success: true, partie });
  } catch (err) {
    console.error('[jeu.controller] Erreur création partie :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur lors de la création de la partie.' });
  }
}

/**
 * Met à jour manuellement les rôles des participants d'une partie en attente
 * (utilisé quand l'admin n'est pas satisfait du tirage aléatoire).
 */
async function updateRolesPartie(req, res) {
  const { id } = req.params;
  const { roles } = req.body;
  const db = getDb();

  if (!Array.isArray(roles) || roles.length === 0) {
    return res.status(400).json({ success: false, message: 'Liste de rôles invalide.' });
  }

  try {
    const jeuRows = await query(db, "SELECT id FROM jeu WHERE id = ? AND statut = 'attente'", [id]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Partie introuvable ou déjà lancée.' });
    }

    const updates = roles
      .filter((entree) => entree && entree.id_joueur && entree.role)
      .map((entree) => query(
        db,
        'UPDATE participation_jeu SET role = ? WHERE id_jeu = ? AND id_joueur = ?',
        [String(entree.role).trim(), id, Number(entree.id_joueur)]
      ));

    await Promise.all(updates);

    await synchroniserPairesAmoureux(db, Number(id));

    const partie = await construirePartieComplete(db, Number(id));
    res.json({ success: true, partie });
  } catch (err) {
    console.error('[jeu.controller] Erreur mise à jour des rôles :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Supprime une partie en attente (les tables liées sont nettoyées par les
 * contraintes `ON DELETE CASCADE` du schéma).
 */
async function deletePartie(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const resultat = await query(db, "DELETE FROM jeu WHERE id = ? AND statut = 'attente'", [id]);
    if (resultat.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Partie introuvable ou déjà lancée.' });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[jeu.controller] Erreur suppression partie :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Lance une partie en attente : passe son statut à `en_cours`. Le client émet ensuite
 * l'événement Socket.io `admin:start-game`, relayé par `admin.handler.js` en `game:started`
 * pour que le Tableau de bord Live s'affiche sans rechargement de page.
 */
async function lancerPartie(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const enCours = await query(db, "SELECT id FROM jeu WHERE statut = 'en_cours' LIMIT 1");
    if (enCours.length > 0 && Number(enCours[0].id) !== Number(id)) {
      return res.status(409).json({
        success: false,
        message: `Une partie est déjà en cours (#${enCours[0].id}). Termine-la avant d'en lancer une autre.`,
      });
    }

    const resultat = await query(db, "UPDATE jeu SET statut = 'en_cours' WHERE id = ? AND statut = 'attente'", [id]);
    if (resultat.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Partie introuvable ou déjà lancée.' });
    }

    const partie = await construireDashboard(db, Number(id));
    const libelle = partie?.nom ? `Partie #${id} — ${partie.nom}` : `Partie #${id}`;
    await journaler(db, {
      idJeu: Number(id),
      categorie: 'partie',
      action: 'partie:lancee',
      message: `${libelle} lancée`,
    });
    res.json({ success: true, partie });
  } catch (err) {
    console.error('[jeu.controller] Erreur lancement partie :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Renvoie la partie actuellement `en_cours`, s'il y en a une, afin de restaurer le
 * Tableau de bord Live sans recharger la page (ouverture de l'onglet, reconnexion admin...).
 */
async function getPartieEnCours(_req, res) {
  const db = getDb();
  try {
    const rows = await query(db, "SELECT id FROM jeu WHERE statut = 'en_cours' ORDER BY id DESC LIMIT 1");
    if (rows.length === 0) {
      return res.json({ success: true, partie: null });
    }
    const partie = await construireDashboard(db, rows[0].id);
    res.json({ success: true, partie });
  } catch (err) {
    console.error('[jeu.controller] Erreur récupération partie en cours :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Liste toutes les missions assignées à un joueur précis pour une partie donnée
 * (Panneau de Détail du Joueur du Tableau de bord Live), avec la consigne et la réponse
 * attendue lues depuis le JSON `defis.donnees`.
 */
async function getMissionsJoueur(req, res) {
  const { id_jeu: idJeu, id_joueur: idJoueur } = req.params;
  const db = getDb();

  try {
    const rows = await query(
      db,
      `SELECT sm.id_defi, sm.est_reussie, sm.date_validation, d.titre, d.type_mission, d.donnees
       FROM suivi_missions sm
       JOIN defis d ON d.id = sm.id_defi
       WHERE sm.id_jeu = ? AND sm.id_joueur = ?
       ORDER BY d.titre ASC`,
      [idJeu, idJoueur]
    );

    const missions = rows.map((row) => ({
      id_defi: row.id_defi,
      titre: row.titre,
      type_mission: row.type_mission,
      est_reussie: !!row.est_reussie,
      date_validation: row.date_validation,
      donnees: parserDonnees(row.donnees),
    }));

    res.json({ success: true, missions });
  } catch (err) {
    console.error('[jeu.controller] Erreur récupération missions joueur :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Validation manuelle d'une mission par l'admin (en cas de souci technique ou pour les
 * missions de type `validation_admin`) : passe `est_reussie` à 1 dans `suivi_missions`.
 * Émet ensuite `mission:validated:admin` pour que l'interface Admin (et plus tard le
 * téléphone du joueur) se mette à jour instantanément, sans rechargement de page.
 */
async function validerMissionManuellement(req, res) {
  const { id_jeu: idJeu, id_joueur: idJoueur, id_defi: idDefi } = req.params;
  const db = getDb();

  try {
    const resultat = await query(
      db,
      'UPDATE suivi_missions SET est_reussie = 1, date_validation = NOW() WHERE id_jeu = ? AND id_joueur = ? AND id_defi = ?',
      [idJeu, idJoueur, idDefi]
    );
    if (resultat.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Mission introuvable pour ce joueur.' });
    }

    const partie = await construireDashboard(db, Number(idJeu));

    const payload = {
      id_jeu: Number(idJeu),
      id_joueur: Number(idJoueur),
      id_defi: Number(idDefi),
      participant: partie ? partie.participants.find((p) => p.id_joueur === Number(idJoueur)) : null,
    };
    getIO().emit('mission:validated:admin', payload);

    // Une validation manuelle (ex. mission `validation_admin`) peut elle aussi faire
    // passer la Barre Globale à 100% → Victoire Crewmates (même déclencheur que
    // `submitMission`, simplement initié par l'Admin plutôt que par le joueur).
    await verifierEtDeclarerVictoire(Number(idJeu));

    const nomJoueurValide = await nomJoueur(db, Number(idJoueur));
    await journaler(db, {
      idJeu: Number(idJeu),
      categorie: 'mission',
      action: 'mission:validee_admin',
      idJoueur: Number(idJoueur),
      idActeur: req.session.joueur?.id || null,
      message: `Mission validée manuellement pour ${nomJoueurValide} (animateur)`,
    });

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[jeu.controller] Erreur validation manuelle de mission :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Élimine un joueur en cours de partie (action manuelle Admin, HORS Conseil) : passe
 * son `etat` à 'mort' dans `participation_jeu` (`etat_affiche` n'est PAS touché — le
 * Projecteur ne doit rien révéler avant le prochain Conseil). Notifie UNIQUEMENT le
 * Tableau de bord Admin, la victime elle-même (room `player:<id>`) et le(s) Médecin(s)
 * — jamais le Projecteur ni les autres joueurs, même règle que pour un kill Imposteur.
 * Pendant un Conseil, utiliser `ejecterJoueur` à la place (déclenche l'animation).
 */
async function eliminerJoueur(req, res) {
  const { id_jeu: idJeu, id_joueur: idJoueur } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(db, "SELECT id, en_conseil FROM jeu WHERE id = ? AND statut = 'en_cours'", [idJeu]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Partie introuvable ou non en cours.' });
    }
    if (jeuRows[0].en_conseil) {
      return res.status(409).json({ success: false, message: 'Utilise "Éjecter" pendant un Conseil.' });
    }

    const morts = await appliquerMort(db, Number(idJeu), Number(idJoueur), {
      syncEtatAffiche: false,
      cause: 'mort:elimination_admin',
    });
    if (morts.length === 0) {
      return res.status(404).json({ success: false, message: 'Joueur introuvable dans cette partie.' });
    }

    await notifierMortsApresElimination(db, Number(idJeu), morts, { syncEtatAffiche: false });

    const partie = await construireDashboard(db, Number(idJeu));
    const participant = partie ? partie.participants.find((p) => p.id_joueur === Number(idJoueur)) : null;

    const payload = { id_jeu: Number(idJeu), id_joueur: Number(idJoueur), participant, morts };

    // Une élimination manuelle par l'Admin (hors Conseil) peut aussi faire basculer
    // le rapport Imposteurs vivants / Autres vivants → Victoire Imposteurs (même
    // déclencheur que le KILL joueur, simplement initié par l'Admin).
    await verifierEtDeclarerVictoire(Number(idJeu));

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[jeu.controller] Erreur élimination joueur :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Conseil — PHASE 2 (Révélation) : l'Admin clique "Éteindre l'audio (Voir les morts)".
 * Coupe l'audio partout, synchronise `etat_affiche = etat` pour TOUS les participants
 * (révèle en une fois toutes les morts survenues depuis le Conseil précédent), démarre
 * le décompte indicatif (`conseil_debut_at`) et passe `phase_conseil` à 'revele'. Émet
 * `council:audio_stopped` avec la vue Projecteur à jour : la grille des joueurs peut
 * enfin s'afficher, victimes grisées.
 */
async function declencherAudioOffConseil(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(db, "SELECT id FROM jeu WHERE id = ? AND statut = 'en_cours' AND en_conseil = 1", [id]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Aucun Conseil en cours pour cette partie.' });
    }

    await query(db, 'UPDATE participation_jeu SET etat_affiche = etat WHERE id_jeu = ?', [id]);
    // Phase 2 : démarre le décompte indicatif du Conseil (durée configurée en partie).
    await query(db, "UPDATE jeu SET phase_conseil = 'revele', conseil_debut_at = NOW() WHERE id = ?", [id]);

    await journaler(db, {
      idJeu: Number(id),
      categorie: 'conseil',
      action: 'conseil:audio_off',
      message: 'Conseil — morts révélées (audio coupé)',
    });

    const vueProjecteur = await construireVueProjecteur(db, Number(id));
    const payload = { id_jeu: Number(id), partie: vueProjecteur };
    getIO().emit('council:audio_stopped', payload);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[jeu.controller] Erreur "Éteindre l\'audio" du Conseil :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Conseil — Mode "vote" UNIQUEMENT : bouton Admin "🗳️ Ouvrir le vote", disponible une
 * fois la grille révélée (Phase 2). Passe `phase_conseil` à 'vote' : les téléphones des
 * joueurs vivants basculent alors sur l'écran de vote (cf. `player.controller.js#voter`),
 * les morts restent bloqués comme aujourd'hui. Aucun vote n'est comptabilisé ici — le
 * scrutin est asynchrone, seule la clôture (cf. `cloturerVoteConseil`) révèle qui a
 * voté pour qui.
 */
async function ouvrirVoteConseil(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(
      db,
      "SELECT id, mode_vote FROM jeu WHERE id = ? AND statut = 'en_cours' AND en_conseil = 1 AND phase_conseil = 'revele'",
      [id]
    );
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Aucun Conseil en Phase 2 (Révélé) pour cette partie.' });
    }
    if (jeuRows[0].mode_vote !== 'vote') {
      return res.status(403).json({ success: false, message: "Cette partie n'utilise pas le mode Vote." });
    }

    await query(db, "UPDATE jeu SET phase_conseil = 'vote' WHERE id = ?", [id]);

    await journaler(db, {
      idJeu: Number(id),
      categorie: 'vote',
      action: 'vote:ouvert',
      message: 'Vote ouvert — les joueurs peuvent voter',
    });

    const vueProjecteur = await construireVueProjecteur(db, Number(id));
    const payload = { id_jeu: Number(id), partie: vueProjecteur };
    getIO().emit('council:vote_opened', payload);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[jeu.controller] Erreur ouverture du vote (Conseil) :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Conseil — Mode "vote" UNIQUEMENT : bouton Admin "🔒 Clôturer le vote". Comptabilise
 * `votes_conseil` pour la session en cours (`conseil_numero`), applique la règle
 * officielle Among Us — le joueur le plus voté est éjecté, SAUF égalité entre
 * plusieurs cibles (ou égalité/majorité pour "Passer") : dans ce cas, personne n'est
 * éjecté. Émet `council:vote_closed` avec le détail complet (qui a voté pour qui, le
 * nombre de voix par cible) pour l'animation de révélation du Projecteur — les
 * téléphones ne reçoivent volontairement aucun détail individuel. `phase_conseil`
 * passe à 'resultat' : l'Admin garde la main pour cliquer "Fin de Conseil" une fois
 * l'animation terminée (cf. `terminerConseil`, inchangé).
 */
async function cloturerVoteConseil(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(
      db,
      "SELECT id, mode_vote, conseil_numero FROM jeu WHERE id = ? AND statut = 'en_cours' AND en_conseil = 1 AND phase_conseil = 'vote'",
      [id]
    );
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Aucun vote en cours pour cette partie.' });
    }
    if (jeuRows[0].mode_vote !== 'vote') {
      return res.status(403).json({ success: false, message: "Cette partie n'utilise pas le mode Vote." });
    }
    const conseilNumero = jeuRows[0].conseil_numero;

    // Seuls les votes de joueurs encore en vie sont comptés (garde-fou : un joueur ne
    // peut de toute façon voter que s'il est vivant, cf. `player.controller.js#voter`).
    const votesRows = await query(
      db,
      `SELECT v.id_votant, v.id_cible, pv.role AS role_votant,
              jv.nom AS nom_votant, jv.photo AS photo_votant,
              jc.nom AS nom_cible, jc.photo AS photo_cible
       FROM votes_conseil v
       JOIN joueurs jv ON jv.id = v.id_votant
       JOIN participation_jeu pv ON pv.id_jeu = v.id_jeu AND pv.id_joueur = v.id_votant
       LEFT JOIN joueurs jc ON jc.id = v.id_cible
       WHERE v.id_jeu = ? AND v.conseil_numero = ? AND pv.etat = 'en vie'
       ORDER BY jv.nom ASC`,
      [id, conseilNumero]
    );

    // Comptage des voix par cible — le Maire compte double.
    const compteurs = new Map();
    votesRows.forEach((vote) => {
      const poids = vote.role_votant === 'maire' ? 2 : 1;
      const cle = vote.id_cible === null ? 'skip' : String(vote.id_cible);
      compteurs.set(cle, (compteurs.get(cle) || 0) + poids);
    });

    let idEjecte = null;
    if (compteurs.size > 0) {
      const maxVoix = Math.max(...compteurs.values());
      const clesAuMax = [...compteurs.entries()].filter(([, voix]) => voix === maxVoix).map(([cle]) => cle);
      // Personne n'est éjecté en cas d'égalité entre plusieurs cibles, ou si "Passer"
      // fait partie des cibles à égalité (règle officielle Among Us).
      if (clesAuMax.length === 1 && clesAuMax[0] !== 'skip') {
        idEjecte = Number(clesAuMax[0]);
      }
    }

    let ejecte = null;
    if (idEjecte !== null) {
      const morts = await appliquerMort(db, Number(id), idEjecte, {
        syncEtatAffiche: true,
        cause: 'mort:ejection_vote',
      });
      const mortsSecondaires = morts.filter((idMort) => idMort !== idEjecte);
      if (mortsSecondaires.length > 0) {
        await notifierMortsApresElimination(db, Number(id), mortsSecondaires, { syncEtatAffiche: true });
      }

      const partieApresEjection = await construireDashboard(db, Number(id));
      const participantEjecte = partieApresEjection
        ? partieApresEjection.participants.find((p) => p.id_joueur === idEjecte)
        : null;
      ejecte = participantEjecte
        ? { id_joueur: idEjecte, nom: participantEjecte.nom, photo: participantEjecte.photo }
        : { id_joueur: idEjecte, nom: null, photo: null };
    }

    const tally = [...compteurs.entries()].map(([cle, voix]) => {
      if (cle === 'skip') return { id_joueur: null, nom: 'Passer', photo: null, nb_votes: voix };
      const vote = votesRows.find((v) => String(v.id_cible) === cle);
      return { id_joueur: Number(cle), nom: vote ? vote.nom_cible : null, photo: vote ? vote.photo_cible : null, nb_votes: voix };
    });

    await query(db, "UPDATE jeu SET phase_conseil = 'resultat' WHERE id = ?", [id]);

    if (ejecte) {
      await journaler(db, {
        idJeu: Number(id),
        categorie: 'vote',
        action: 'vote:ejection',
        idJoueur: ejecte.id_joueur,
        conseilNumero,
        message: `${ejecte.nom || 'Joueur'} éjecté au vote (${tally.map((t) => `${t.nom || 'Passer'}: ${t.nb_votes}`).join(', ')})`,
      });
    } else {
      await journaler(db, {
        idJeu: Number(id),
        categorie: 'vote',
        action: 'vote:egalite',
        conseilNumero,
        message: `Vote clôturé — personne éjecté (${tally.map((t) => `${t.nom || 'Passer'}: ${t.nb_votes}`).join(', ')})`,
      });
    }

    const vueProjecteur = await construireVueProjecteur(db, Number(id));
    const payload = {
      id_jeu: Number(id),
      votes: votesRows.map((v) => ({
        id_votant: v.id_votant,
        nom_votant: v.nom_votant,
        photo_votant: v.photo_votant,
        id_cible: v.id_cible,
        nom_cible: v.nom_cible,
        photo_cible: v.photo_cible,
      })),
      tally,
      ejecte,
      partie: vueProjecteur,
    };
    getIO().emit('council:vote_closed', payload);

    if (ejecte) {
      await notifierMedecins(Number(id));
    }

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[jeu.controller] Erreur clôture du vote (Conseil) :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Conseil — PHASE 3 (Éjection par vote) : passe le joueur ciblé en mort en BDD
 * (`etat` ET `etat_affiche`, car la grille est déjà révélée à ce stade — l'animation
 * plein écran du Projecteur masque la transition pendant ~5 secondes). Émission
 * GLOBALE de `council:ejection` (contrairement au kill Imposteur, le Projecteur DOIT
 * recevoir cet événement : c'est lui qui joue l'animation). Volontairement AUCUNE
 * vérification de fin de partie ici — elle n'a lieu qu'à la fin du Conseil, pour
 * laisser l'animation se terminer tranquillement (cf. `terminerConseil`).
 */
async function ejecterJoueur(req, res) {
  const { id_jeu: idJeu, id_joueur: idJoueur } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(db, "SELECT id FROM jeu WHERE id = ? AND statut = 'en_cours' AND en_conseil = 1", [idJeu]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Aucun Conseil en cours pour cette partie.' });
    }

    const morts = await appliquerMort(db, Number(idJeu), Number(idJoueur), {
      syncEtatAffiche: true,
      cause: 'mort:ejection_conseil',
    });
    if (morts.length === 0) {
      return res.status(404).json({ success: false, message: 'Joueur introuvable dans cette partie.' });
    }

    const mortsSecondaires = morts.filter((idMort) => idMort !== Number(idJoueur));
    if (mortsSecondaires.length > 0) {
      await notifierMortsApresElimination(db, Number(idJeu), mortsSecondaires, { syncEtatAffiche: true });
    }

    const partie = await construireDashboard(db, Number(idJeu));
    const participant = partie ? partie.participants.find((p) => p.id_joueur === Number(idJoueur)) : null;

    const payload = {
      id_jeu: Number(idJeu),
      id_joueur: Number(idJoueur),
      nom: participant ? participant.nom : null,
      photo: participant ? participant.photo : null,
      participant,
    };
    getIO().emit('council:ejection', payload);
    await notifierMedecins(Number(idJeu));

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[jeu.controller] Erreur éjection Conseil :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Conseil — Bouton "Fin de Conseil" : sort du mode Conseil (`en_conseil = 0`,
 * `phase_conseil = NULL`) puis lance le déclencheur n°3 de la vérification de
 * victoire (les deux conditions, suite aux éjections par vote). Si aucune victoire
 * n'est déclarée, émet `council:ended` pour que tout le monde reprenne la partie
 * normalement (téléphones → missions, Projecteur → grille normale). Si une victoire
 * EST déclarée, `verifierEtDeclarerVictoire` a déjà émis `game:ended` : on n'émet
 * alors PAS `council:ended`, pour éviter de faire clignoter l'UI de jeu avant l'écran
 * de victoire (cf. "éviter les conflits d'animations").
 */
async function terminerConseil(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(db, "SELECT id FROM jeu WHERE id = ? AND statut = 'en_cours' AND en_conseil = 1", [id]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Aucun Conseil en cours pour cette partie.' });
    }

    const jeuConseilRows = await query(
      db,
      'SELECT conseil_numero FROM jeu WHERE id = ? LIMIT 1',
      [id]
    );
    const conseilNumero = jeuConseilRows[0]?.conseil_numero || 1;

    const terminesPrecedents = await query(
      db,
      `SELECT heure FROM journal_partie
       WHERE id_jeu = ? AND action = 'conseil:termine'
       ORDER BY heure DESC LIMIT 1`,
      [id]
    );
    const heureDebutPeriode = terminesPrecedents[0]?.heure || null;

    await query(
      db,
      "UPDATE jeu SET en_conseil = 0, phase_conseil = NULL, conseil_debut_at = NULL WHERE id = ?",
      [id]
    );
    await reinitialiserCompteursEntreConseils(db, Number(id));

    await revelerMortsPourDetective(db, Number(id), conseilNumero);
    await rattacherEntreesPeriodeDetective(db, Number(id), conseilNumero, heureDebutPeriode);
    await notifierDetectives(Number(id));

    await journaler(db, {
      idJeu: Number(id),
      categorie: 'conseil',
      action: 'conseil:termine',
      conseilNumero,
      message: 'Conseil terminé — reprise de la partie',
    });

    const victoire = await verifierEtDeclarerVictoire(Number(id));
    if (!victoire) {
      getIO().emit('council:ended', { id_jeu: Number(id) });
    }

    res.json({ success: true, id_jeu: Number(id), victoire: victoire || null });
  } catch (err) {
    console.error('[jeu.controller] Erreur fin de Conseil :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Bouton manuel Admin "Victoire Imposteurs (Sabotage non réparé)" : force la
 * déclaration de victoire des Imposteurs sans passer par les conditions
 * automatiques (utile quand un sabotage n'est pas réparé à temps, hors-scope des
 * 3 déclencheurs automatiques).
 */
async function victoireManuelleImposteurs(req, res) {
  const { id } = req.params;

  try {
    const victoire = await declarerVictoireManuelle(Number(id), 'imposteurs');
    if (!victoire) {
      return res.status(404).json({ success: false, message: 'Partie introuvable ou déjà terminée.' });
    }
    res.json({ success: true, ...victoire });
  } catch (err) {
    console.error('[jeu.controller] Erreur victoire manuelle Imposteurs :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * GET /api/jeu/etat-public — SEUL endpoint accessible SANS authentification (utilisé
 * par la page de connexion `views/index.html`). Un joueur peut se retrouver sur cette
 * page (borne fixe déconnectée en fin de Conseil, ou avant même de se connecter) pendant
 * qu'un Conseil ou un Sabotage est en cours ailleurs ; sans cet appel, il verrait juste
 * le formulaire de login sans aucune indication. Ne renvoie STRICTEMENT rien de sensible
 * (pas de missions, pas de rôles, pas d'état des joueurs) : uniquement de quoi savoir
 * s'il faut afficher l'écran "Conseil en cours" ou "Sabotage en cours" par-dessus le
 * formulaire (anciennement `GET /api/conseil/etat-public`, renommé pour couvrir aussi
 * le Sabotage).
 */
async function getEtatJeuPublic(_req, res) {
  const db = getDb();
  try {
    const rows = await query(
      db,
      "SELECT en_conseil, phase_conseil, sabotage_actif, brouillage_cameras, duree_conseil_minutes, duree_sabotage_minutes, conseil_debut_at, sabotage_debut_at FROM jeu WHERE statut = 'en_cours' ORDER BY id DESC LIMIT 1"
    );
    if (rows.length === 0) {
      return res.json({
        success: true, en_conseil: false, phase_conseil: null, sabotage_actif: false, brouillage_cameras: false,
      });
    }
    res.json({
      success: true,
      en_conseil: Boolean(rows[0].en_conseil),
      phase_conseil: rows[0].phase_conseil,
      sabotage_actif: Boolean(rows[0].sabotage_actif),
      brouillage_cameras: Boolean(rows[0].brouillage_cameras),
      ...construireTempsIndicatifs(rows[0]),
    });
  } catch (err) {
    console.error('[jeu.controller] Erreur récupération état public du jeu :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /jeu/:id/sabotage/toggle — bouton Admin "Sabotage" / "Résoudre le Sabotage" de la
 * barre d'actions globales du Tableau de bord Live. Bascule simplement `sabotage_actif`
 * (0 → 1 ou 1 → 0) et émet l'événement Socket.io correspondant à TOUT le monde :
 * `sabotage:started` (déclenche l'écran Caméléon rouge plein écran sur les téléphones
 * et la grosse alerte sur le Projecteur) ou `sabotage:ended` (referme ces écrans, retour
 * à l'affichage normal). C'est le même événement que celui émis par
 * `player.controller.js#sabotage` (déclenché par un Imposteur) pour l'activation —
 * seule la résolution (retour à `sabotage:ended`) passe obligatoirement par ce bouton
 * Admin, aucun rôle joueur n'ayant d'action de "réparation" dédiée à ce stade.
 */
async function basculerSabotage(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(db, "SELECT id, sabotage_actif FROM jeu WHERE id = ? AND statut = 'en_cours'", [id]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Partie introuvable ou non en cours.' });
    }

    const nouveauSabotageActif = jeuRows[0].sabotage_actif ? 0 : 1;
    const io = getIO();
    if (nouveauSabotageActif) {
      const payload = await activerSabotage(db, id);
      const payloadComplet = {
        id_jeu: Number(id),
        sabotage_actif: true,
        sabotage_debut_at: payload.sabotage_debut_at,
        brouillage_cameras: true,
      };
      io.emit('sabotage:started', payloadComplet);
      io.emit('camera:jammed', { id_jeu: Number(id), brouillage_cameras: true });
      await journaler(db, {
        idJeu: Number(id),
        categorie: 'sabotage',
        action: 'sabotage:demarre',
        idActeur: req.session.joueur?.id || null,
        message: 'Sabotage activé (animateur)',
      });
      await notifierTousImposteursVivants(db, Number(id));
      await notifierIngenieursVivants(db, Number(id));
      res.json({ success: true, ...payloadComplet });
    } else {
      await desactiverSabotage(db, id);
      const payload = { id_jeu: Number(id), sabotage_actif: false, brouillage_cameras: false };
      io.emit('sabotage:ended', payload);
      io.emit('camera:fixed', payload);
      await journaler(db, {
        idJeu: Number(id),
        categorie: 'sabotage',
        action: 'sabotage:resolu',
        idActeur: req.session.joueur?.id || null,
        message: 'Sabotage résolu (animateur)',
      });
      await notifierTousImposteursVivants(db, Number(id));
      await notifierIngenieursVivants(db, Number(id));
      res.json({ success: true, ...payload });
    }
  } catch (err) {
    console.error('[jeu.controller] Erreur bascule sabotage :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /jeu/:id/cameras/toggle — bouton Admin "📡 Brouiller les Caméras" / "🛠️ Réparer
 * les Caméras" du Tableau de bord Live (Salle de Sécurité). Bascule simplement
 * `jeu.brouillage_cameras` (0 → 1 ou 1 → 0) et émet l'événement Socket.io correspondant
 * à TOUT le monde : `camera:jammed` (affiche l'effet "neige TV" plein écran par-dessus
 * la grille de caméras, cf. `views/security`) ou `camera:fixed` (referme cet écran).
 * Même paire d'événements que celle émise par `player.controller.js#brouillerCameras`
 * (déclenchement Imposteur) pour l'activation — seule la résolution passe
 * obligatoirement par ce bouton Admin, aucun rôle joueur n'ayant d'action de
 * réparation dédiée (indépendant du Sabotage classique, `sabotage_actif`).
 */
async function basculerBrouillageCameras(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(db, "SELECT id, brouillage_cameras FROM jeu WHERE id = ? AND statut = 'en_cours'", [id]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Partie introuvable ou non en cours.' });
    }

    const nouveauBrouillage = jeuRows[0].brouillage_cameras ? 0 : 1;
    if (nouveauBrouillage) {
      await activerBrouillageCameras(db, id);
    } else {
      await desactiverBrouillageCameras(db, id);
    }

    const payload = {
      id_jeu: Number(id),
      brouillage_cameras: Boolean(nouveauBrouillage),
      dernier_brouillage_cameras_at: nouveauBrouillage ? new Date().toISOString() : undefined,
    };
    getIO().emit(nouveauBrouillage ? 'camera:jammed' : 'camera:fixed', payload);

    await journaler(db, {
      idJeu: Number(id),
      categorie: 'cameras',
      action: nouveauBrouillage ? 'cameras:brouillees' : 'cameras:reparees',
      idActeur: req.session.joueur?.id || null,
      message: nouveauBrouillage ? 'Caméras brouillées (animateur)' : 'Caméras réparées (animateur)',
    });

    await notifierTousImposteursVivants(db, Number(id));
    await notifierIngenieursVivants(db, Number(id));

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[jeu.controller] Erreur bascule brouillage caméras :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /jeu/:id/conseil/appeler — équivalent Admin du bouton "📢 Appeler le Conseil" du
 * téléphone (`player.controller.js#appelerConseil`), pour le bouton "Appeler un Conseil"
 * de la barre d'actions globales du Tableau de bord Live. Contrairement à la version
 * joueur, l'Admin n'est jamais un participant de la partie (`participation_jeu`) : on
 * ne vérifie donc ni son rôle ni son état, uniquement que la partie est `en_cours` et
 * qu'aucun Conseil n'est déjà ouvert. Même effet ensuite : `en_conseil = 1`,
 * `phase_conseil = 'appel'`, `council:called` émis globalement.
 */
async function appelerConseilAdmin(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const jeuRows = await query(db, "SELECT id FROM jeu WHERE id = ? AND statut = 'en_cours' AND en_conseil = 0", [id]);
    if (jeuRows.length === 0) {
      return res.status(409).json({ success: false, message: 'Un Conseil est déjà en cours, ou partie introuvable.' });
    }

    // `conseil_numero` incrémenté à CHAQUE appel : isole les votes de cette session de
    // Conseil de ceux d'un Conseil précédent dans la même partie (cf. `votes_conseil`).
    await query(
      db,
      "UPDATE jeu SET en_conseil = 1, phase_conseil = 'appel', conseil_numero = conseil_numero + 1, conseil_debut_at = NULL WHERE id = ?",
      [id]
    );

    const conseilRows = await query(db, 'SELECT conseil_numero FROM jeu WHERE id = ? LIMIT 1', [id]);
    const conseilNumero = conseilRows[0]?.conseil_numero || 1;

    const nomAdmin = req.session.joueur?.nom || 'Animateur';
    await journaler(db, {
      idJeu: Number(id),
      categorie: 'conseil',
      action: 'conseil:appele',
      idActeur: req.session.joueur?.id || null,
      conseilNumero,
      message: `Conseil appelé par ${nomAdmin}`,
    });

    const payload = {
      id_jeu: Number(id),
      id_joueur: null,
      nom: nomAdmin,
    };
    getIO().emit('council:called', payload);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[jeu.controller] Erreur appel au Conseil (Admin) :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * GET /api/projector/etat-actuel — équivalent de `getPartieEnCours`, mais renvoie la
 * vue PROJECTEUR (`etat_affiche`, jamais `etat`) : c'est cet endpoint que
 * `projector.js` doit appeler, jamais `/api/jeu/en-cours` (réservé au Tableau de bord
 * Admin, qui doit voir les morts en temps réel).
 */
async function getVueProjecteurActuelle(_req, res) {
  const db = getDb();
  try {
    const rows = await query(db, "SELECT id FROM jeu WHERE statut = 'en_cours' ORDER BY id DESC LIMIT 1");
    if (rows.length === 0) {
      return res.json({ success: true, partie: null });
    }
    const partie = await construireVueProjecteur(db, rows[0].id);
    res.json({ success: true, partie });
  } catch (err) {
    console.error('[jeu.controller] Erreur récupération vue Projecteur :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Termine une partie en cours : passe `jeu.statut` à 'termine'.
 * Émet `game:ended` pour que tous les clients basculent leur affichage.
 */
async function terminerPartie(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const majResultat = await query(
      db,
      "UPDATE jeu SET statut = 'termine' WHERE id = ? AND statut = 'en_cours'",
      [id]
    );
    if (majResultat.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Partie introuvable ou déjà terminée.' });
    }

    getIO().emit('game:ended', { id_jeu: Number(id), resultat: null, victors: [] });
    await journaler(db, {
      idJeu: Number(id),
      categorie: 'partie',
      action: 'partie:terminee',
      idActeur: req.session.joueur?.id || null,
      message: `Partie #${id} terminée manuellement (animateur)`,
    });
    res.json({ success: true, id_jeu: Number(id) });
  } catch (err) {
    console.error('[jeu.controller] Erreur terminaison de partie :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * GET /api/jeu/:id/limites — état complet des cooldowns/quotas (dashboard admin).
 */
async function getLimitesPartie(req, res) {
  const { id } = req.params;
  const db = getDb();

  try {
    const vue = await construireVueLimitesAdmin(db, Number(id));
    if (!vue) {
      return res.status(404).json({ success: false, message: 'Partie introuvable.' });
    }
    if (vue.statut !== 'en_cours') {
      return res.status(400).json({ success: false, message: 'Cette partie n\'est pas en cours.' });
    }
    res.json({ success: true, limites: vue });
  } catch (err) {
    console.error('[jeu.controller] Erreur récupération limites :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/jeu/:id/limites — modifie durées, cooldowns et quotas en cours de partie.
 */
async function updateLimitesPartie(req, res) {
  const { id } = req.params;
  const db = getDb();
  const idJeu = Number(id);

  try {
    const jeuRows = await query(db, "SELECT id, statut, en_conseil FROM jeu WHERE id = ? AND statut = 'en_cours'", [idJeu]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Partie en cours introuvable.' });
    }

    const resultat = await mettreAJourReglesPartie(db, idJeu, req.body || {});
    if (!resultat.ok) {
      return res.status(400).json({ success: false, message: resultat.message });
    }

    const dureesModifiees = resultat.dureesModifiees.conseil || resultat.dureesModifiees.sabotage;
    await synchroniserApresModificationLimites(db, idJeu, { dureesModifiees });

    const champsModifies = Object.keys(req.body || {}).filter((cle) => req.body[cle] !== undefined);
    await journaler(db, {
      idJeu,
      categorie: 'admin',
      action: 'admin:limites-modifiees',
      message: `Règles modifiées en direct : ${champsModifies.join(', ')}`,
    });

    const limites = await construireVueLimitesAdmin(db, idJeu);
    res.json({ success: true, limites });
  } catch (err) {
    console.error('[jeu.controller] Erreur modification limites :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

const LIBELLES_RESET_LIMITES = {
  cooldown_kill: 'Cooldown kill',
  cooldown_cameras: 'Cooldown brouillage caméras',
  cooldown_sabotage: 'Cooldown sabotage équipe',
  quota_kills_conseil: 'Quota kills entre Conseils',
  quota_brouillages_conseil: 'Quota brouillages entre Conseils',
  quota_brouillages_partie: 'Quota brouillages partie',
  quota_sabotages_conseil: 'Quota sabotages entre Conseils',
  quota_sabotages_partie: 'Quota sabotages partie',
  ingenier_reparations: 'Réparations Ingénieur',
  ingenier_recharges: 'Recharges caméras Ingénieur',
  tous_cooldowns: 'Tous les cooldowns',
  tous_quotas_conseil: 'Tous les quotas entre Conseils',
};

/**
 * POST /api/jeu/:id/limites/reset — reset cooldown ou quota (global ou par joueur).
 */
async function resetLimitesPartie(req, res) {
  const { id } = req.params;
  const { type, id_joueur: idJoueurBody } = req.body || {};
  const db = getDb();
  const idJeu = Number(id);

  try {
    const jeuRows = await query(db, "SELECT id, en_conseil FROM jeu WHERE id = ? AND statut = 'en_cours'", [idJeu]);
    if (jeuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Partie en cours introuvable.' });
    }

    const idJoueur = idJoueurBody != null ? Number(idJoueurBody) : null;
    if (idJoueurBody != null && (!Number.isInteger(idJoueur) || idJoueur <= 0)) {
      return res.status(400).json({ success: false, message: 'Joueur invalide.' });
    }

    const resultat = await executerResetLimites(db, idJeu, type, idJoueur, !!jeuRows[0].en_conseil);
    if (!resultat.ok) {
      return res.status(400).json({ success: false, message: resultat.message });
    }

    await synchroniserApresModificationLimites(db, idJeu, {
      imposteurs: !!resultat.sync.imposteurs,
      ingenieurs: !!resultat.sync.ingenieurs,
    });

    const libelle = LIBELLES_RESET_LIMITES[type] || type;
    const nomCible = idJoueur ? await nomJoueur(db, idJoueur) : null;
    await journaler(db, {
      idJeu,
      categorie: 'admin',
      action: 'admin:limites-reset',
      idJoueur: idJoueur || null,
      message: nomCible
        ? `Reset « ${libelle} » pour ${nomCible}`
        : `Reset « ${libelle} » (tous)`,
    });

    const limites = await construireVueLimitesAdmin(db, idJeu);
    res.json({ success: true, limites });
  } catch (err) {
    console.error('[jeu.controller] Erreur reset limites :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

module.exports = {
  listRoles,
  listParties,
  getPartieById,
  getPartieEnAttente,
  createPartie,
  updateRolesPartie,
  deletePartie,
  lancerPartie,
  getPartieEnCours,
  getMissionsJoueur,
  validerMissionManuellement,
  eliminerJoueur,
  declencherAudioOffConseil,
  ouvrirVoteConseil,
  cloturerVoteConseil,
  ejecterJoueur,
  terminerConseil,
  victoireManuelleImposteurs,
  getVueProjecteurActuelle,
  getEtatJeuPublic,
  basculerSabotage,
  basculerBrouillageCameras,
  appelerConseilAdmin,
  terminerPartie,
  getLimitesPartie,
  updateLimitesPartie,
  resetLimitesPartie,
};
