const { getDb } = require('../config/database');
const { getIO } = require('../sockets');
const { query } = require('../utils/db.util');
const { verifierEtDeclarerVictoire } = require('../services/victoire.service');
const { construireVueMedecin, notifierMedecins } = require('../services/medecin.service');
const { journaler, nomJoueur } = require('../services/journal.service');
const { construireDossierDetective } = require('../services/detective.service');
const {
  chargerDescriptionRole,
  capacitesRoleDisponibles,
  appliquerMort,
  notifierMortsApresElimination,
  chargerPartenaireAmoureux,
} = require('../services/roles.service');
const {
  activerBrouillageCameras,
  desactiverBrouillageCameras,
  trouverPosteParToken,
} = require('../services/postesReparation.service');
const {
  chargerReglesJeu,
  evaluerKill,
  evaluerSabotage,
  evaluerCameras,
  construireLimitesImposteur,
  construireLimitesIngenieur,
  notifierTousImposteursVivants,
  activerSabotage,
  activerSabotageParImposteur,
  desactiverSabotage,
  evaluerIngenieurSabotage,
  evaluerIngenieurCameras,
  construireTempsIndicatifs,
  notifierIngenieursVivants,
} = require('../services/limites.service');

const TYPES_AVEC_FORMULAIRE = ['question_reponse', 'qcm', 'multi_reponses'];

/**
 * Reconstruit un objet JS à partir de la colonne JSON `defis.donnees`.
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
 * Nettoie l'objet `donnees` d'une mission avant de l'envoyer au téléphone du joueur :
 * retire systématiquement les champs secrets (`reponse_attendue`, `code_animateur`) pour
 * qu'un Crewmate ne puisse jamais lire la bonne réponse dans la réponse réseau — la
 * validation se fait uniquement côté serveur (cf. `verifierReponse`).
 */
function assainirDonnees(typeMission, donnees) {
  const base = {
    consigne: donnees.consigne || '',
    image_globale: donnees.image_globale || null,
  };

  if (typeMission === 'qcm') {
    base.options = (donnees.options || []).map((option) => ({
      id: option.id,
      texte: option.texte,
      image_option: option.image_option || option.img_url || null,
    }));
  } else if (typeMission === 'multi_reponses') {
    base.elements = (donnees.elements || []).map((element) => ({
      label: element.label,
      image_specifique: element.image_specifique || null,
    }));
  }

  return base;
}

function normaliser(valeur) {
  return String(valeur ?? '').trim().toLowerCase();
}

/**
 * Vérifie la réponse envoyée par un Crewmate (ou tout rôle non-imposteur) selon le
 * `type_mission`. Les Imposteurs ne passent jamais par cette fonction (bypass furtif).
 */
function verifierReponse(typeMission, donnees, body) {
  if (typeMission === 'question_reponse' || typeMission === 'qcm') {
    return normaliser(body.reponse) === normaliser(donnees.reponse_attendue);
  }

  if (typeMission === 'multi_reponses') {
    const reponses = body.reponses || {};
    const elements = donnees.elements || [];
    if (elements.length === 0) return false;
    return elements.every((element, index) => normaliser(reponses[index]) === normaliser(element.reponse_attendue));
  }

  return false;
}

/**
 * Calcule la progression personnelle du joueur (toutes ses missions, quel que soit son
 * rôle) et la progression globale de la partie (UNIQUEMENT les missions des rôles
 * non-imposteurs — les validations furtives des imposteurs en sont exclues).
 */
async function calculerProgressions(db, idJeu, idJoueur) {
  const [personalRows, globalRows] = await Promise.all([
    query(
      db,
      'SELECT COUNT(*) AS total, COALESCE(SUM(est_reussie), 0) AS reussies FROM suivi_missions WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idJoueur]
    ),
    query(
      db,
      `SELECT COUNT(*) AS total, COALESCE(SUM(sm.est_reussie), 0) AS reussies
       FROM suivi_missions sm
       JOIN participation_jeu p ON p.id_jeu = sm.id_jeu AND p.id_joueur = sm.id_joueur
       WHERE sm.id_jeu = ? AND p.role != 'imposteur'`,
      [idJeu]
    ),
  ]);

  return {
    personal: { total: Number(personalRows[0].total), reussies: Number(personalRows[0].reussies) },
    global: { total: Number(globalRows[0].total), reussies: Number(globalRows[0].reussies) },
  };
}

/**
 * Reconstruit la fiche "dashboard" d'un participant (utilisée par `player:eliminated`,
 * déjà écouté par `admin.js`, pour rester synchronisé même quand l'élimination vient
 * d'un joueur — pas de l'admin).
 */
async function construireParticipantDashboard(db, idJeu, idJoueur) {
  const rows = await query(
    db,
    `SELECT p.id_joueur, p.role, p.etat, j.nom, j.photo,
            COUNT(sm.id_defi) AS total_missions,
            COALESCE(SUM(CASE WHEN sm.est_reussie = 1 THEN 1 ELSE 0 END), 0) AS missions_reussies
     FROM participation_jeu p
     JOIN joueurs j ON j.id = p.id_joueur
     LEFT JOIN suivi_missions sm ON sm.id_jeu = p.id_jeu AND sm.id_joueur = p.id_joueur
     WHERE p.id_jeu = ? AND p.id_joueur = ?
     GROUP BY p.id_joueur, p.role, p.etat, j.nom, j.photo`,
    [idJeu, idJoueur]
  );
  if (rows.length === 0) return null;

  return {
    ...rows[0],
    total_missions: Number(rows[0].total_missions),
    missions_reussies: Number(rows[0].missions_reussies),
  };
}

/**
 * Cherche la partie `en_cours` à laquelle participe le joueur de la session.
 * Retourne `null` si aucune partie n'est en cours, ou si ce joueur n'y participe pas
 * (dans les deux cas, le téléphone doit afficher "Erreur : pas de partie en cours").
 */
async function trouverParticipationEnCours(db, idJoueur) {
  const jeuRows = await query(
    db,
    `SELECT id, sabotage_actif, brouillage_cameras, poste_reparation_cameras_actif, en_conseil, phase_conseil, conseil_numero, mode_vote,
            duree_conseil_minutes, duree_sabotage_minutes,
            conseil_debut_at, sabotage_debut_at,
            max_sabotages_partie, max_sabotages_entre_conseils, max_kills_entre_conseils,
            cooldown_kill_minutes, cooldown_cameras_minutes, cooldown_sabotage_minutes,
            max_brouillages_cameras_partie, max_brouillages_cameras_entre_conseils,
            nb_sabotages_partie, nb_sabotages_depuis_conseil, dernier_sabotage_at,
            max_reparations_sabotage_ingenieur, max_recharges_cameras_ingenieur
     FROM jeu WHERE statut = 'en_cours' ORDER BY id DESC LIMIT 1`
  );
  if (jeuRows.length === 0) return null;

  const participationRows = await query(
    db,
    'SELECT role, etat, notes, nb_kills_depuis_conseil, dernier_kill_at, nb_brouillages_cameras_partie, nb_brouillages_cameras_depuis_conseil, dernier_brouillage_cameras_at, sherif_tir_utilise, nb_reparations_sabotage_ingenieur, nb_recharges_cameras_utilisees FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?',
    [jeuRows[0].id, idJoueur]
  );
  if (participationRows.length === 0) return null;

  return { jeu: jeuRows[0], participation: participationRows[0] };
}

/**
 * GET /api/player/state — état complet pour l'interface furtive du téléphone :
 * rôle, état (vivant/mort), missions (avec données assainies) et, si le joueur est
 * Imposteur, la liste de ses alliés et des cibles éliminables (joueurs non-imposteurs
 * en vie). Un Crewmate ne reçoit jamais `allies`/`cibles`. Si le joueur est Médecin
 * (Monitoring), `joueurs` contient l'état RÉEL (vivant/mort) de tous les participants
 * — c'est ce qui alimente sa modale "Outils" (voir les morts en direct), sans jamais
 * changer son écran de jeu principal (toujours identique au Caméléon).
 */
async function getState(req, res) {
  const db = getDb();
  const idJoueur = req.session.joueur.id;

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.json({ success: true, jeu: null });
    }

    const idJeu = contexte.jeu.id;
    const { role, etat, sherif_tir_utilise: sherifTirUtilise } = contexte.participation;
    const estImposteur = role === 'imposteur';

    const missionsRows = await query(
      db,
      `SELECT sm.id_defi, sm.est_reussie, d.titre, d.type_mission, d.donnees
       FROM suivi_missions sm
       JOIN defis d ON d.id = sm.id_defi
       WHERE sm.id_jeu = ? AND sm.id_joueur = ?
       ORDER BY d.titre ASC`,
      [idJeu, idJoueur]
    );

    const missions = missionsRows.map((row) => ({
      id_defi: row.id_defi,
      titre: row.titre,
      type_mission: row.type_mission,
      est_reussie: !!row.est_reussie,
      donnees: assainirDonnees(row.type_mission, parserDonnees(row.donnees)),
    }));

    let allies = [];
    let cibles = [];
    if (estImposteur) {
      [allies, cibles] = await Promise.all([
        query(
          db,
          `SELECT j.id, j.nom, j.photo, p.etat
           FROM participation_jeu p
           JOIN joueurs j ON j.id = p.id_joueur
           WHERE p.id_jeu = ? AND p.role = 'imposteur' AND p.id_joueur != ?
           ORDER BY j.nom ASC`,
          [idJeu, idJoueur]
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
    }

    let joueursMedecin = [];
    if (role === 'medecin' && capacitesRoleDisponibles(role, etat, contexte.jeu)) {
      joueursMedecin = await construireVueMedecin(idJeu);
    }

    let dossierDetective = null;
    if (role === 'detective' && capacitesRoleDisponibles(role, etat, contexte.jeu)) {
      dossierDetective = await construireDossierDetective(idJeu);
    }

    let partenaireAmoureux = null;
    if (role === 'amoureux') {
      partenaireAmoureux = await chargerPartenaireAmoureux(db, idJeu, idJoueur);
    }

    let ciblesSherif = [];
    if (role === 'sherif' && etat === 'en vie' && capacitesRoleDisponibles(role, etat, contexte.jeu) && !sherifTirUtilise) {
      ciblesSherif = await query(
        db,
        `SELECT j.id, j.nom, j.photo
         FROM participation_jeu p
         JOIN joueurs j ON j.id = p.id_joueur
         WHERE p.id_jeu = ? AND p.id_joueur != ? AND p.etat = 'en vie'
         ORDER BY j.nom ASC`,
        [idJeu, idJoueur]
      );
    }

    // Signalement de mort : joueur non-Imposteur vivant hors Conseil ; la liste affichée
    // contient tous les vivants (Caméléon), la validation Imposteur se fait côté serveur.
    let ciblesSignalement = [];
    if (etat === 'en vie' && role !== 'imposteur' && !contexte.jeu.en_conseil) {
      ciblesSignalement = await query(
        db,
        `SELECT j.id, j.nom, j.photo
         FROM participation_jeu p
         JOIN joueurs j ON j.id = p.id_joueur
         WHERE p.id_jeu = ? AND p.id_joueur != ? AND p.etat = 'en vie'
         ORDER BY j.nom ASC`,
        [idJeu, idJoueur]
      );
    }

    const roleDescription = await chargerDescriptionRole(db, role);
    const capacitesDisponibles = capacitesRoleDisponibles(role, etat, contexte.jeu);

    // Conseil — Mode "vote" : uniquement pendant la Phase de vote, pour un joueur
    // vivant, on renvoie la liste des cibles possibles (tous les vivants, vote pour
    // soi-même autorisé) ainsi que le vote déjà enregistré (permet d'afficher la
    // sélection courante et de la modifier jusqu'à la clôture par l'Admin).
    let ciblesVote = [];
    let monVote;
    if (contexte.jeu.mode_vote === 'vote' && contexte.jeu.phase_conseil === 'vote' && etat === 'en vie') {
      ciblesVote = await query(
        db,
        `SELECT j.id, j.nom, j.photo
         FROM participation_jeu p
         JOIN joueurs j ON j.id = p.id_joueur
         WHERE p.id_jeu = ? AND p.etat = 'en vie'
         ORDER BY j.nom ASC`,
        [idJeu]
      );

      const monVoteRows = await query(
        db,
        'SELECT id_cible FROM votes_conseil WHERE id_jeu = ? AND conseil_numero = ? AND id_votant = ?',
        [idJeu, contexte.jeu.conseil_numero, idJoueur]
      );
      monVote = monVoteRows.length > 0 ? monVoteRows[0].id_cible : undefined;
    }

    const temps = construireTempsIndicatifs(contexte.jeu);
    let limites = null;
    if (estImposteur && etat === 'en vie') {
      limites = construireLimitesImposteur(contexte.jeu, contexte.participation);
    }
    let limitesIngenieur = null;
    if (role === 'ingenieur' && etat === 'en vie') {
      limitesIngenieur = construireLimitesIngenieur(contexte.jeu, contexte.participation);
    }

    res.json({
      success: true,
      jeu: {
        id: Number(idJeu),
        sabotage_actif: !!contexte.jeu.sabotage_actif,
        brouillage_cameras: !!contexte.jeu.brouillage_cameras,
        en_conseil: !!contexte.jeu.en_conseil,
        phase_conseil: contexte.jeu.phase_conseil || null,
        mode_vote: contexte.jeu.mode_vote,
        ...temps,
      },
      role,
      etat,
      role_description: roleDescription,
      capacites_disponibles: capacitesDisponibles,
      sherif_tir_utilise: !!sherifTirUtilise,
      partenaire_amoureux: partenaireAmoureux,
      missions,
      allies,
      cibles,
      cibles_sherif: ciblesSherif,
      cibles_signalement: ciblesSignalement,
      joueurs: joueursMedecin,
      dossier_detective: dossierDetective,
      cibles_vote: ciblesVote,
      mon_vote: monVote,
      limites,
      limites_ingenieur: limitesIngenieur,
      notes: contexte.participation.notes || '',
    });
  } catch (err) {
    console.error('[player.controller] Erreur récupération état joueur :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

const NOTES_MAX_LENGTH = 10000;

/**
 * PUT /api/player/notes — Enregistre ou met à jour les notes privées du joueur pour la partie en cours.
 */
async function enregistrerNotes(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }

    const notesBrutes = req.body?.notes;
    if (typeof notesBrutes !== 'string') {
      return res.status(400).json({ success: false, message: 'Contenu de note invalide.' });
    }

    const notes = notesBrutes.trim();
    if (notes.length > NOTES_MAX_LENGTH) {
      return res.status(400).json({ success: false, message: `Note trop longue (max ${NOTES_MAX_LENGTH} caractères).` });
    }

    await query(
      db,
      'UPDATE participation_jeu SET notes = ? WHERE id_jeu = ? AND id_joueur = ?',
      [notes || null, contexte.jeu.id, idJoueur]
    );

    res.json({ success: true, notes });
  } catch (err) {
    console.error('[player.controller] Erreur enregistrement notes :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * DELETE /api/player/notes — Supprime les notes privées du joueur pour la partie en cours.
 */
async function supprimerNotes(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }

    await query(
      db,
      'UPDATE participation_jeu SET notes = NULL WHERE id_jeu = ? AND id_joueur = ?',
      [contexte.jeu.id, idJoueur]
    );

    res.json({ success: true, notes: '' });
  } catch (err) {
    console.error('[player.controller] Erreur suppression notes :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/mission/:id/submit — Bypass furtif :
 * - Imposteur → validée instantanément, quelle que soit la réponse envoyée.
 * - Autre rôle (Crewmate, médecin, détective...) → réponse vérifiée côté serveur.
 * Émet `mission:updated` (progression personnelle + globale déjà calculées) pour que
 * le téléphone du joueur, l'admin et le projecteur se mettent à jour sans rechargement.
 */
async function submitMission(req, res) {
  const idDefi = Number(req.params.id);
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;
    const { role } = contexte.participation;
    const estImposteur = role === 'imposteur';

    const suiviRows = await query(
      db,
      `SELECT sm.est_reussie, d.type_mission, d.donnees
       FROM suivi_missions sm
       JOIN defis d ON d.id = sm.id_defi
       WHERE sm.id_jeu = ? AND sm.id_joueur = ? AND sm.id_defi = ?`,
      [idJeu, idJoueur, idDefi]
    );
    if (suiviRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Mission introuvable pour ce joueur.' });
    }

    const { type_mission: typeMission } = suiviRows[0];
    if (suiviRows[0].est_reussie) {
      return res.status(409).json({ success: false, message: 'Mission déjà validée.' });
    }
    if (!TYPES_AVEC_FORMULAIRE.includes(typeMission)) {
      return res.status(400).json({
        success: false,
        message: "Cette mission doit être validée par l'animateur.",
      });
    }

    let reussie = estImposteur; // Bypass furtif : toujours vrai pour un Imposteur.
    if (!estImposteur) {
      const donnees = parserDonnees(suiviRows[0].donnees);
      reussie = verifierReponse(typeMission, donnees, req.body || {});
    }

    if (!reussie) {
      return res.status(400).json({ success: false, message: 'Réponse incorrecte, réessaie !' });
    }

    await query(
      db,
      'UPDATE suivi_missions SET est_reussie = 1, date_validation = NOW() WHERE id_jeu = ? AND id_joueur = ? AND id_defi = ?',
      [idJeu, idJoueur, idDefi]
    );

    const progression = await calculerProgressions(db, idJeu, idJoueur);

    const payload = {
      id_jeu: idJeu,
      id_joueur: idJoueur,
      id_defi: idDefi,
      furtive: estImposteur,
      personal: progression.personal,
      global: progression.global,
    };
    getIO().emit('mission:updated', payload);

    const nomActeur = await nomJoueur(db, idJoueur);
    await journaler(db, {
      idJeu,
      categorie: 'mission',
      action: estImposteur ? 'mission:validee_furtive' : 'mission:validee',
      idJoueur: idJoueur,
      idActeur: idJoueur,
      message: estImposteur
        ? `${nomActeur} a validé une mission (Imposteur)`
        : `${nomActeur} a réussi une mission`,
    });

    // Déclencheur n°1 de la vérification de victoire : la Barre Globale vient
    // potentiellement de passer à 100% → Victoire Crewmates (émet `game:ended` si oui).
    await verifierEtDeclarerVictoire(idJeu);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[player.controller] Erreur soumission mission :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/kill/:id_cible — réservé aux Imposteurs vivants, hors Conseil. La
 * cible doit être un joueur non-imposteur encore en vie (impossible d'éliminer un
 * allié). Contrairement à l'ancienne version, cet événement N'EST PLUS diffusé
 * globalement : seuls trois destinataires sont notifiés en direct —
 *   - la VICTIME elle-même (`player:killed`, sur sa room `player:<id>`) → écran rouge ;
 *   - le Tableau de bord ADMIN (`player:eliminated`, room `room:admin`) ;
 *   - le(s) MÉDECIN(S) de la partie (`medecin:etat-joueurs`, cf. medecin.service.js).
 * Le Projecteur et les autres joueurs ne reçoivent RIEN : `participation_jeu.etat`
 * passe à 'mort' immédiatement (pour les conditions de victoire et le Médecin), mais
 * `etat_affiche` (utilisé par le Projecteur) n'est mis à jour qu'au prochain Conseil.
 */
async function kill(req, res) {
  const idCible = Number(req.params.id_cible);
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.role !== 'imposteur' || contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: 'Action réservée aux Imposteurs en vie.' });
    }
    if (contexte.jeu.en_conseil) {
      return res.status(403).json({ success: false, message: 'Impossible de tuer pendant un Conseil.' });
    }

    const regles = await chargerReglesJeu(db, idJeu);
    const participationRows = await query(
      db,
      'SELECT nb_kills_depuis_conseil, dernier_kill_at FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idJoueur]
    );
    const evalKill = evaluerKill(regles, participationRows[0] || {});
    if (!evalKill.disponible) {
      return res.status(403).json({ success: false, message: evalKill.message });
    }

    const cibleRows = await query(
      db,
      'SELECT role, etat FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idCible]
    );
    if (cibleRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Joueur introuvable dans cette partie.' });
    }
    if (cibleRows[0].role === 'imposteur') {
      return res.status(403).json({ success: false, message: "Impossible d'éliminer un allié." });
    }
    if (cibleRows[0].etat === 'mort') {
      return res.status(409).json({ success: false, message: 'Ce joueur est déjà mort.' });
    }

    const morts = await appliquerMort(db, idJeu, idCible, {
      syncEtatAffiche: false,
      cause: 'mort:kill_imposteur',
      idActeur: idJoueur,
    });
    if (morts.length === 0) {
      return res.status(409).json({ success: false, message: 'Ce joueur est déjà mort.' });
    }

    await query(
      db,
      'UPDATE participation_jeu SET nb_kills_depuis_conseil = nb_kills_depuis_conseil + 1, dernier_kill_at = NOW() WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idJoueur]
    );

    await notifierMortsApresElimination(db, idJeu, morts, { syncEtatAffiche: false });

    const participant = await construireParticipantDashboard(db, idJeu, idCible);

    // Déclencheur n°2 de la vérification de victoire : Imposteurs en vie >= Autres en vie.
    const victoire = await verifierEtDeclarerVictoire(idJeu);

    res.json({
      success: true,
      id_jeu: idJeu,
      id_joueur: idCible,
      participant,
      victoire: victoire || undefined,
    });
  } catch (err) {
    console.error('[player.controller] Erreur élimination (kill) :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/signalement-mort/:id_acteur — un joueur vivant (non-Imposteur) déclare
 * avoir été tué et désigne un suspect. La victime meurt toujours, sans aucune indication
 * sur le rôle du suspect (Caméléon). Comptabilisation silencieuse du Kill sur l'Imposteur
 * désigné si applicable ; sinon l'animateur corrige manuellement via le journal.
 */
async function signalementMort(req, res) {
  const idActeur = Number(req.params.id_acteur);
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Action impossible.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: 'Action impossible.' });
    }
    if (contexte.participation.role === 'imposteur') {
      return res.status(403).json({ success: false, message: 'Action impossible.' });
    }
    if (contexte.jeu.en_conseil) {
      return res.status(403).json({ success: false, message: 'Action impossible.' });
    }
    if (idActeur === idJoueur) {
      return res.status(400).json({ success: false, message: 'Action impossible.' });
    }

    const acteurRows = await query(
      db,
      `SELECT role, etat, nb_kills_depuis_conseil, dernier_kill_at, nb_recharges_cameras_utilisees
       FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?`,
      [idJeu, idActeur]
    );
    if (acteurRows.length === 0) {
      return res.status(400).json({ success: false, message: 'Action impossible.' });
    }

    const morts = await appliquerMort(db, idJeu, idJoueur, {
      syncEtatAffiche: false,
      cause: 'mort:signalement_joueur',
      idActeur,
    });
    if (morts.length === 0) {
      return res.status(403).json({ success: false, message: 'Action impossible.' });
    }

    // Comptabilisation silencieuse : uniquement si le suspect est un Imposteur vivant
    // encore autorisé à Kill — jamais révélé à la victime.
    const acteur = acteurRows[0];
    if (acteur.role === 'imposteur' && acteur.etat === 'en vie') {
      const regles = await chargerReglesJeu(db, idJeu);
      const evalKill = evaluerKill(regles, acteur);
      if (evalKill.disponible) {
        await query(
          db,
          'UPDATE participation_jeu SET nb_kills_depuis_conseil = nb_kills_depuis_conseil + 1, dernier_kill_at = NOW() WHERE id_jeu = ? AND id_joueur = ?',
          [idJeu, idActeur]
        );
      }
    }

    await notifierMortsApresElimination(db, idJeu, morts, { syncEtatAffiche: false });

    const victoire = await verifierEtDeclarerVictoire(idJeu);

    res.json({
      success: true,
      id_jeu: idJeu,
      id_joueur: idJoueur,
      id_acteur: idActeur,
      victoire: victoire || undefined,
    });
  } catch (err) {
    console.error('[player.controller] Erreur signalement de mort :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/sabotage — réservé aux Imposteurs vivants. Active `jeu.sabotage_actif`
 * et notifie TOUT le monde via `sabotage:started` (même événement que celui émis par le
 * bouton Admin `jeu.controller.js#basculerSabotage` lors de l'activation) : chaque
 * téléphone bascule sur l'écran Caméléon rouge plein écran (`#player-sabotage-screen`),
 * le Projecteur affiche sa grosse alerte rouge, et la page de connexion (`login.js`)
 * masque le formulaire pour toute borne fixe déconnectée entre-temps. Seul l'Admin peut
 * ensuite résoudre le sabotage (`sabotage:ended`), aucun rôle joueur n'ayant d'action de
 * réparation dédiée à ce stade du jeu.
 */
async function sabotage(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.role !== 'imposteur' || contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: 'Action réservée aux Imposteurs en vie.' });
    }
    if (contexte.jeu.en_conseil) {
      return res.status(403).json({ success: false, message: 'Impossible de saboter pendant un Conseil.' });
    }

    const regles = await chargerReglesJeu(db, idJeu);
    const evalSabotage = evaluerSabotage(regles);
    if (!evalSabotage.disponible) {
      return res.status(403).json({ success: false, message: evalSabotage.message });
    }

    await activerSabotageParImposteur(db, idJeu);

    const payload = { id_jeu: Number(idJeu), sabotage_actif: true, sabotage_debut_at: new Date().toISOString(), brouillage_cameras: true };
    const io = getIO();
    io.emit('sabotage:started', payload);
    io.emit('camera:jammed', { id_jeu: Number(idJeu), brouillage_cameras: true });

    const nomImposteur = await nomJoueur(db, idJoueur);
    await journaler(db, {
      idJeu,
      categorie: 'sabotage',
      action: 'sabotage:demarre',
      idActeur: idJoueur,
      message: `Sabotage déclenché par ${nomImposteur}`,
    });

    await notifierTousImposteursVivants(db, idJeu);
    await notifierIngenieursVivants(db, idJeu);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[player.controller] Erreur sabotage :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/cameras/jam — réservé aux Imposteurs vivants (bouton "📡 Brouiller
 * les Caméras" de `#modal-outils-imposteur`). Active `jeu.brouillage_cameras` et
 * notifie TOUT le monde via `camera:jammed` (même événement que celui émis par le
 * bouton Admin `jeu.controller.js#basculerBrouillageCameras` lors de l'activation) :
 * seule la Salle de Sécurité (`views/security`) réagit réellement à cet événement
 * (effet "neige TV" plein écran par-dessus la grille de caméras) — indépendant du
 * Sabotage classique (`sabotage_actif`), les deux mécaniques peuvent coexister. Comme
 * pour le Sabotage, seul l'Admin peut ensuite réparer les caméras (`camera:fixed`),
 * aucun rôle joueur n'ayant d'action de réparation dédiée à ce stade.
 */
async function brouillerCameras(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.role !== 'imposteur' || contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: 'Action réservée aux Imposteurs en vie.' });
    }
    if (contexte.jeu.en_conseil) {
      return res.status(403).json({ success: false, message: 'Impossible de brouiller les caméras pendant un Conseil.' });
    }
    if (contexte.jeu.sabotage_actif) {
      return res.status(403).json({ success: false, message: 'Les caméras sont déjà coupées par le Sabotage en cours.' });
    }

    const regles = await chargerReglesJeu(db, idJeu);
    const participationRows = await query(
      db,
      `SELECT nb_brouillages_cameras_partie, nb_brouillages_cameras_depuis_conseil, dernier_brouillage_cameras_at
       FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?`,
      [idJeu, idJoueur]
    );
    const evalCameras = evaluerCameras(regles, participationRows[0] || {});
    if (!evalCameras.disponible) {
      return res.status(403).json({ success: false, message: evalCameras.message });
    }

    await activerBrouillageCameras(db, idJeu);
    await query(
      db,
      `UPDATE participation_jeu
       SET nb_brouillages_cameras_partie = nb_brouillages_cameras_partie + 1,
           nb_brouillages_cameras_depuis_conseil = nb_brouillages_cameras_depuis_conseil + 1,
           dernier_brouillage_cameras_at = NOW()
       WHERE id_jeu = ? AND id_joueur = ?`,
      [idJeu, idJoueur]
    );

    const payload = { id_jeu: Number(idJeu), brouillage_cameras: true };
    getIO().emit('camera:jammed', payload);

    const nomImposteur = await nomJoueur(db, idJoueur);
    await journaler(db, {
      idJeu,
      categorie: 'cameras',
      action: 'cameras:brouillees',
      idActeur: idJoueur,
      message: `Caméras brouillées par ${nomImposteur}`,
    });

    await notifierTousImposteursVivants(db, idJeu);
    await notifierIngenieursVivants(db, idJeu);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[player.controller] Erreur brouillage caméras :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/sherif/kill/:id_cible — le Shérif peut tirer une fois par partie.
 * Si la cible est Imposteur : elle meurt, le Shérif survit. Sinon : le Shérif meurt.
 */
async function sherifKill(req, res) {
  const idCible = Number(req.params.id_cible);
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.role !== 'sherif' || contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: 'Action réservée au Shérif en vie.' });
    }
    if (!capacitesRoleDisponibles('sherif', 'en vie', contexte.jeu)) {
      return res.status(403).json({ success: false, message: 'Action indisponible pendant un Conseil ou un Sabotage.' });
    }
    if (contexte.participation.sherif_tir_utilise) {
      return res.status(409).json({ success: false, message: 'Tu as déjà utilisé ton tir.' });
    }
    if (idCible === idJoueur) {
      return res.status(400).json({ success: false, message: 'Tu ne peux pas te cibler toi-même.' });
    }

    const cibleRows = await query(
      db,
      'SELECT role, etat FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idCible]
    );
    if (cibleRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Joueur introuvable dans cette partie.' });
    }
    if (cibleRows[0].etat === 'mort') {
      return res.status(409).json({ success: false, message: 'Ce joueur est déjà mort.' });
    }

    await query(db, 'UPDATE participation_jeu SET sherif_tir_utilise = 1 WHERE id_jeu = ? AND id_joueur = ?', [idJeu, idJoueur]);

    const cibleImposteur = cibleRows[0].role === 'imposteur';
    let morts = [];

    if (cibleImposteur) {
      morts = await appliquerMort(db, idJeu, idCible, {
        syncEtatAffiche: false,
        cause: 'mort:sherif_tir_reussi',
        idActeur: idJoueur,
      });
      await notifierMortsApresElimination(db, idJeu, morts, { syncEtatAffiche: false });
      const victoire = await verifierEtDeclarerVictoire(idJeu);
      res.json({
        success: true,
        resultat: 'imposteur_elimine',
        id_jeu: idJeu,
        id_cible: idCible,
        morts,
        victoire: victoire || undefined,
      });
    } else {
      morts = await appliquerMort(db, idJeu, idJoueur, {
        syncEtatAffiche: false,
        cause: 'mort:sherif_echec',
        idActeur: idJoueur,
      });
      await notifierMortsApresElimination(db, idJeu, morts, { syncEtatAffiche: false });
      const victoire = await verifierEtDeclarerVictoire(idJeu);
      res.json({
        success: true,
        resultat: 'sherif_elimine',
        id_jeu: idJeu,
        morts,
        victoire: victoire || undefined,
      });
    }
  } catch (err) {
    console.error('[player.controller] Erreur tir Shérif :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/sabotage/resoudre — l'Ingénieur peut résoudre un Sabotage actif.
 */
async function resoudreSabotageIngenieur(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.role !== 'ingenieur' || contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: "Action réservée à l'Ingénieur en vie." });
    }
    if (contexte.jeu.en_conseil) {
      return res.status(403).json({ success: false, message: 'Impossible pendant un Conseil.' });
    }
    if (!contexte.jeu.sabotage_actif) {
      return res.status(409).json({ success: false, message: 'Aucun Sabotage en cours.' });
    }

    const regles = await chargerReglesJeu(db, idJeu);
    const participationRows = await query(
      db,
      'SELECT nb_reparations_sabotage_ingenieur FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idJoueur]
    );
    const evalReparation = evaluerIngenieurSabotage(regles, participationRows[0] || {});
    if (!evalReparation.disponible) {
      return res.status(403).json({ success: false, message: evalReparation.message });
    }

    await query(
      db,
      'UPDATE participation_jeu SET nb_reparations_sabotage_ingenieur = nb_reparations_sabotage_ingenieur + 1 WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idJoueur]
    );
    await desactiverSabotage(db, idJeu);

    const payload = { id_jeu: Number(idJeu), sabotage_actif: false, brouillage_cameras: false };
    const io = getIO();
    io.emit('sabotage:ended', payload);
    io.emit('camera:fixed', payload);

    const nomIngenieur = await nomJoueur(db, idJoueur);
    await journaler(db, {
      idJeu,
      categorie: 'sabotage',
      action: 'sabotage:resolu_ingenieur',
      idActeur: idJoueur,
      message: `Sabotage résolu par l'Ingénieur ${nomIngenieur}`,
    });

    await notifierTousImposteursVivants(db, idJeu);
    await notifierIngenieursVivants(db, idJeu);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[player.controller] Erreur résolution Sabotage (Ingénieur) :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/cameras/reparer — l'Ingénieur répare les caméras en 1 clic
 * (sans scan QR). Les autres joueurs passent par `/cameras/reparer/scan`.
 */
async function reparerCamerasIngenieur(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.role !== 'ingenieur' || contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: "Action réservée à l'Ingénieur en vie." });
    }
    if (contexte.jeu.en_conseil) {
      return res.status(403).json({ success: false, message: 'Impossible pendant un Conseil.' });
    }

    const regles = await chargerReglesJeu(db, idJeu);
    const participationRows = await query(
      db,
      'SELECT nb_recharges_cameras_utilisees FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idJoueur]
    );
    const evalReparation = evaluerIngenieurCameras(regles, participationRows[0] || {});
    if (!evalReparation.disponible) {
      return res.status(403).json({ success: false, message: evalReparation.message });
    }

    await query(
      db,
      'UPDATE participation_jeu SET nb_recharges_cameras_utilisees = nb_recharges_cameras_utilisees + 1 WHERE id_jeu = ? AND id_joueur = ?',
      [idJeu, idJoueur]
    );
    await desactiverBrouillageCameras(db, idJeu);

    const payload = { id_jeu: Number(idJeu), brouillage_cameras: false };
    getIO().emit('camera:fixed', payload);

    const nomIngenieur = await nomJoueur(db, idJoueur);
    await journaler(db, {
      idJeu,
      categorie: 'cameras',
      action: 'cameras:reparees_ingenieur',
      idActeur: idJoueur,
      message: `Caméras réparées par l'Ingénieur ${nomIngenieur}`,
    });

    await notifierTousImposteursVivants(db, idJeu);
    await notifierIngenieursVivants(db, idJeu);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[player.controller] Erreur réparation caméras (Ingénieur) :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/cameras/reparer/scan — tout joueur vivant peut réparer en scannant
 * le bon terminal QR (Ingénieur, Imposteur, équipage…). L'Ingénieur peut aussi
 * utiliser le bouton direct sans scan (`/cameras/reparer`).
 */
async function reparerCamerasParScan(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';

  if (!token) {
    return res.status(400).json({ success: false, message: 'Scannez un terminal de réparation (QR code).' });
  }

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;
    const { etat } = contexte.participation;

    if (etat !== 'en vie') {
      return res.status(403).json({ success: false, message: 'Seuls les joueurs en vie peuvent réparer les caméras.' });
    }
    if (contexte.jeu.en_conseil) {
      return res.status(403).json({ success: false, message: 'Impossible pendant un Conseil.' });
    }
    if (contexte.jeu.sabotage_actif) {
      return res.status(403).json({ success: false, message: 'Pendant un Sabotage, répare d\'abord le Sabotage.' });
    }
    if (!contexte.jeu.brouillage_cameras) {
      return res.status(403).json({ success: false, message: 'Les caméras ne sont pas brouillées.' });
    }

    const posteScanne = await trouverPosteParToken(db, token);
    if (!posteScanne) {
      return res.status(404).json({ success: false, message: 'Terminal inconnu.' });
    }

    const posteActif = contexte.jeu.poste_reparation_cameras_actif;
    if (!posteActif) {
      return res.status(403).json({ success: false, message: 'Aucun terminal de réparation requis pour le moment.' });
    }
    if (Number(posteActif) !== Number(posteScanne.id)) {
      return res.status(403).json({ success: false, message: 'Mauvais terminal — continue la recherche.' });
    }

    await desactiverBrouillageCameras(db, idJeu);

    const payload = { id_jeu: Number(idJeu), brouillage_cameras: false };
    getIO().emit('camera:fixed', payload);

    const nomActeur = await nomJoueur(db, idJoueur);
    await journaler(db, {
      idJeu,
      categorie: 'cameras',
      action: 'cameras:reparees_scan',
      idActeur: idJoueur,
      message: `Caméras réparées par ${nomActeur} (${posteScanne.label})`,
    });

    await notifierTousImposteursVivants(db, idJeu);
    await notifierIngenieursVivants(db, idJeu);

    res.json({ success: true, ...payload, poste: posteScanne.label });
  } catch (err) {
    console.error('[player.controller] Erreur réparation caméras (scan) :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/conseil — n'importe quel joueur vivant peut appeler un Conseil.
 * Conseil — PHASE 1 (Déclenchement) : passe `jeu.en_conseil = 1` et
 * `jeu.phase_conseil = 'appel'`, puis notifie tout le monde via `council:called`.
 * Tous les téléphones (et le Projecteur) basculent alors sur l'écran "Conseil en
 * cours" avec l'audio `/audio/council.mp3` en boucle — sans décompte (temps d'arrivée
 * en salle). Le décompte indicatif et la Phase 2 (révélation des morts) sont
 * déclenchés manuellement par l'Admin via « Éteindre l'audio » (cf. jeu.controller.js).
 */
async function appelerConseil(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: 'Seul un joueur vivant peut appeler un Conseil.' });
    }
    if (contexte.jeu.en_conseil) {
      return res.status(409).json({ success: false, message: 'Un Conseil est déjà en cours.' });
    }

    // `conseil_numero` incrémenté à CHAQUE appel : isole les votes de cette session de
    // Conseil de ceux d'un Conseil précédent dans la même partie (cf. `votes_conseil`).
    // `conseil_debut_at` reste NULL en Phase 1 : le décompte indicatif ne démarre qu'à
    // la Phase 2 (Admin « Éteindre l'audio »), le temps que tout le monde arrive en salle.
    await query(
      db,
      "UPDATE jeu SET en_conseil = 1, phase_conseil = 'appel', conseil_numero = conseil_numero + 1, conseil_debut_at = NULL WHERE id = ?",
      [idJeu]
    );

    const conseilRows = await query(db, 'SELECT conseil_numero FROM jeu WHERE id = ? LIMIT 1', [idJeu]);
    const conseilNumero = conseilRows[0]?.conseil_numero || 1;

    const payload = {
      id_jeu: Number(idJeu),
      id_joueur: idJoueur,
      nom: req.session.joueur.nom,
    };
    await journaler(db, {
      idJeu,
      categorie: 'conseil',
      action: 'conseil:appele',
      idActeur: idJoueur,
      conseilNumero,
      message: `Conseil appelé par ${req.session.joueur.nom}`,
    });
    getIO().emit('council:called', payload);

    res.json({ success: true, ...payload });
  } catch (err) {
    console.error('[player.controller] Erreur appel au Conseil :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * PUT /api/player/vote — Conseil, Mode "vote" UNIQUEMENT. Réservé aux joueurs vivants,
 * uniquement pendant `phase_conseil = 'vote'`. `id_cible` peut être `null` (vote
 * "Passer" / blanc, comme dans Among Us) ou l'identifiant d'un joueur vivant de la
 * partie (le vote pour soi-même est autorisé). Le vote est un UPSERT : un joueur peut
 * changer d'avis autant de fois qu'il le souhaite jusqu'à ce que l'Admin clôture le
 * scrutin (cf. `jeu.controller.js#cloturerVoteConseil`). Aucune identité n'est
 * diffusée en direct : seul un compteur de participation (`council:vote_progress`)
 * est envoyé à l'Admin, pour qu'il sache quand clôturer. Le Projecteur reçoit
 * `council:player_voted` (identité du votant uniquement, pas sa cible) pour afficher
 * le badge « I voted » sur la carte du joueur.
 */
async function voter(req, res) {
  const idJoueur = req.session.joueur.id;
  const db = getDb();

  try {
    const contexte = await trouverParticipationEnCours(db, idJoueur);
    if (!contexte) {
      return res.status(404).json({ success: false, message: 'Aucune partie en cours.' });
    }
    const idJeu = contexte.jeu.id;

    if (contexte.participation.etat !== 'en vie') {
      return res.status(403).json({ success: false, message: 'Seul un joueur vivant peut voter.' });
    }
    if (contexte.jeu.mode_vote !== 'vote') {
      return res.status(403).json({ success: false, message: "Cette partie n'utilise pas le mode Vote." });
    }
    if (!contexte.jeu.en_conseil || contexte.jeu.phase_conseil !== 'vote') {
      return res.status(409).json({ success: false, message: "Le vote n'est pas ouvert." });
    }

    const { id_cible: idCibleBody } = req.body || {};
    let idCible = null;
    if (idCibleBody !== null && idCibleBody !== undefined && idCibleBody !== '') {
      idCible = Number(idCibleBody);
      const cibleRows = await query(
        db,
        "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ? AND etat = 'en vie'",
        [idJeu, idCible]
      );
      if (cibleRows.length === 0) {
        return res.status(400).json({ success: false, message: 'Cible de vote invalide.' });
      }
    }

    await query(
      db,
      `INSERT INTO votes_conseil (id_jeu, conseil_numero, id_votant, id_cible)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id_cible = VALUES(id_cible), horodatage = CURRENT_TIMESTAMP`,
      [idJeu, contexte.jeu.conseil_numero, idJoueur, idCible]
    );

    const [votantsRows, vivantsRows] = await Promise.all([
      query(
        db,
        'SELECT COUNT(*) AS total FROM votes_conseil WHERE id_jeu = ? AND conseil_numero = ?',
        [idJeu, contexte.jeu.conseil_numero]
      ),
      query(db, "SELECT COUNT(*) AS total FROM participation_jeu WHERE id_jeu = ? AND etat = 'en vie'", [idJeu]),
    ]);

    getIO().to('room:admin').emit('council:vote_progress', {
      id_jeu: Number(idJeu),
      votants: Number(votantsRows[0].total),
      total_vivants: Number(vivantsRows[0].total),
    });

    getIO().emit('council:player_voted', {
      id_jeu: Number(idJeu),
      id_votant: Number(idJoueur),
    });

    const nomVotant = await nomJoueur(db, idJoueur);
    let messageVote;
    if (idCible == null) {
      messageVote = `${nomVotant} vote « Passer »`;
    } else {
      const nomCible = await nomJoueur(db, idCible);
      messageVote = `${nomVotant} vote pour ${nomCible}`;
    }
    await journaler(db, {
      idJeu,
      categorie: 'vote',
      action: 'vote:cast',
      idJoueur: idCible,
      idActeur: idJoueur,
      message: messageVote,
    });

    res.json({ success: true, id_cible: idCible });
  } catch (err) {
    console.error('[player.controller] Erreur vote au Conseil :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

/**
 * Permet au joueur connecté de modifier son propre mot de passe.
 */
async function changerMotDePasse(req, res) {
  const { mdp, mdp_confirm } = req.body;
  const idJoueur = req.session.joueur?.id;

  if (!idJoueur) {
    return res.status(401).json({ success: false, message: 'Non authentifié.' });
  }

  const nouveauMdp = String(mdp ?? '').trim();
  const confirmation = String(mdp_confirm ?? '').trim();

  if (!nouveauMdp) {
    return res.status(400).json({ success: false, message: 'Mot de passe requis.' });
  }

  if (nouveauMdp !== confirmation) {
    return res.status(400).json({ success: false, message: 'Les mots de passe ne correspondent pas.' });
  }

  const db = getDb();

  try {
    await query(db, 'UPDATE joueurs SET mdp = ? WHERE id = ?', [nouveauMdp, idJoueur]);
    res.json({ success: true, message: 'Mot de passe modifié avec succès.' });
  } catch (err) {
    console.error('[player.controller] Erreur changement mot de passe :', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

module.exports = {
  getState,
  submitMission,
  kill,
  signalementMort,
  sherifKill,
  sabotage,
  resoudreSabotageIngenieur,
  brouillerCameras,
  reparerCamerasIngenieur,
  reparerCamerasParScan,
  appelerConseil,
  voter,
  enregistrerNotes,
  supprimerNotes,
  changerMotDePasse,
};
