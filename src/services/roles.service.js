const { getIO } = require('../sockets');
const { query } = require('../utils/db.util');
const { journalerMort } = require('./journal.service');
const { notifierMedecins } = require('./medecin.service');
const { notifierTousImposteursVivants } = require('./limites.service');

/** Rôles dont les capacités actives sont bloquées pendant un Conseil ou un Sabotage. */
const ROLES_BLOQUES_PENDANT_CONSEIL_SABOTAGE = new Set(['sherif', 'medecin', 'detective']);

/**
 * Compte le nombre de « slots » occupés par les rôles spéciaux (amoureux = 2 joueurs).
 */
function compterSlotsRolesSpeciaux(rolesSpeciauxNoms) {
  return rolesSpeciauxNoms.reduce((total, nom) => total + (nom === 'amoureux' ? 2 : 1), 0);
}

/**
 * Répartit les rôles comme `distribuerRoles` historique, mais gère le couple d'amoureux
 * (2 joueurs liés) et retourne les paires à enregistrer en BDD.
 */
function distribuerRolesAvecPaires(joueursIds, nbSaboteurs, rolesSpeciauxNoms) {
  const ordreAleatoire = [...joueursIds].sort(() => Math.random() - 0.5);
  const attribution = new Map();
  const pairesAmoureux = [];

  let curseur = 0;
  for (let i = 0; i < nbSaboteurs; i += 1) {
    attribution.set(ordreAleatoire[curseur], 'imposteur');
    curseur += 1;
  }

  rolesSpeciauxNoms.forEach((nomRole) => {
    if (nomRole === 'amoureux') {
      const id1 = ordreAleatoire[curseur];
      const id2 = ordreAleatoire[curseur + 1];
      attribution.set(id1, 'amoureux');
      attribution.set(id2, 'amoureux');
      pairesAmoureux.push([id1, id2]);
      curseur += 2;
    } else {
      attribution.set(ordreAleatoire[curseur], nomRole);
      curseur += 1;
    }
  });

  for (; curseur < ordreAleatoire.length; curseur += 1) {
    attribution.set(ordreAleatoire[curseur], 'crewmate');
  }

  return { attribution, pairesAmoureux };
}

/**
 * Lie les partenaires amoureux en BDD après création de la partie.
 */
async function lierPairesAmoureux(db, idJeu, paires) {
  await Promise.all(
    paires.map(([id1, id2]) => Promise.all([
      query(db, 'UPDATE participation_jeu SET id_partenaire_amoureux = ? WHERE id_jeu = ? AND id_joueur = ?', [id2, idJeu, id1]),
      query(db, 'UPDATE participation_jeu SET id_partenaire_amoureux = ? WHERE id_jeu = ? AND id_joueur = ?', [id1, idJeu, id2]),
    ]))
  );
}

/**
 * Recalcule les liens amoureux après une modification manuelle des rôles (Lobby).
 */
async function synchroniserPairesAmoureux(db, idJeu) {
  await query(db, 'UPDATE participation_jeu SET id_partenaire_amoureux = NULL WHERE id_jeu = ?', [idJeu]);

  const amoureux = await query(
    db,
    "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND role = 'amoureux' ORDER BY id_joueur ASC",
    [idJeu]
  );

  for (let i = 0; i < amoureux.length - 1; i += 2) {
    const id1 = amoureux[i].id_joueur;
    const id2 = amoureux[i + 1].id_joueur;
    await query(db, 'UPDATE participation_jeu SET id_partenaire_amoureux = ? WHERE id_jeu = ? AND id_joueur = ?', [id2, idJeu, id1]);
    await query(db, 'UPDATE participation_jeu SET id_partenaire_amoureux = ? WHERE id_jeu = ? AND id_joueur = ?', [id1, idJeu, id2]);
  }
}

/**
 * Charge la description d'un rôle depuis le catalogue.
 */
async function chargerDescriptionRole(db, nomRole) {
  const rows = await query(db, 'SELECT description FROM roles WHERE nom = ? LIMIT 1', [nomRole]);
  return rows[0]?.description || '';
}

/**
 * Indique si les capacités actives du rôle sont utilisables (vivant, hors Conseil,
 * hors Sabotage — sauf Ingénieur qui peut agir pendant un Sabotage / brouillage).
 */
function capacitesRoleDisponibles(role, etat, jeu) {
  if (etat !== 'en vie') return false;
  if (jeu.en_conseil) return false;
  if (role === 'ingenieur') return true;
  if (jeu.sabotage_actif && ROLES_BLOQUES_PENDANT_CONSEIL_SABOTAGE.has(role)) return false;
  if (jeu.sabotage_actif) return false;
  return true;
}

/**
 * Notifie tout le monde qu'un Tapageur vient de mourir (révèle son rôle).
 */
function notifierMortTapageur(idJeu, nomJoueur) {
  getIO().emit('tapageur:mort', {
    id_jeu: Number(idJeu),
    nom: nomJoueur,
    message: `Le Tapageur ${nomJoueur} est mort !`,
  });
}

/**
 * Applique la mort d'un joueur et déclenche les effets de rôle associés.
 */
async function appliquerMort(db, idJeu, idJoueur, options = {}) {
  const {
    syncEtatAffiche = false,
    cause = 'mort:inconnue',
    notifierPartenaire = true,
    idActeur = null,
  } = options;

  const joueurRows = await query(
    db,
    `SELECT p.etat, p.role, p.id_partenaire_amoureux, j.nom
     FROM participation_jeu p
     JOIN joueurs j ON j.id = p.id_joueur
     WHERE p.id_jeu = ? AND p.id_joueur = ?`,
    [idJeu, idJoueur]
  );
  if (joueurRows.length === 0 || joueurRows[0].etat === 'mort') {
    return [];
  }

  const { role, id_partenaire_amoureux: idPartenaire, nom } = joueurRows[0];
  const morts = [Number(idJoueur)];

  if (syncEtatAffiche) {
    await query(
      db,
      "UPDATE participation_jeu SET etat = 'mort', etat_affiche = 'mort' WHERE id_jeu = ? AND id_joueur = ?",
      [idJeu, idJoueur]
    );
  } else {
    await query(db, "UPDATE participation_jeu SET etat = 'mort' WHERE id_jeu = ? AND id_joueur = ?", [idJeu, idJoueur]);
  }

  await journalerMort(db, idJeu, idJoueur, cause, { idActeur });

  if (role === 'tapageur') {
    notifierMortTapageur(idJeu, nom);
  }

  if (notifierPartenaire && role === 'amoureux' && idPartenaire) {
    const partenaireRows = await query(
      db,
      "SELECT etat FROM participation_jeu WHERE id_jeu = ? AND id_joueur = ?",
      [idJeu, idPartenaire]
    );
    if (partenaireRows.length > 0 && partenaireRows[0].etat === 'en vie') {
      const sousMorts = await appliquerMort(db, idJeu, idPartenaire, {
        syncEtatAffiche,
        cause: 'mort:amoureux_cascade',
        notifierPartenaire: false,
      });
      morts.push(...sousMorts);
    }
  }

  return morts;
}

/**
 * Notifie admin, victimes et médecins après une ou plusieurs morts.
 */
async function notifierMortsApresElimination(db, idJeu, idsMorts, options = {}) {
  const { syncEtatAffiche = false } = options;
  const io = getIO();

  for (const idMort of idsMorts) {
    const participantRows = await query(
      db,
      `SELECT p.id_joueur, p.role, p.etat, j.nom, j.photo,
              COUNT(sm.id_defi) AS total_missions,
              COALESCE(SUM(CASE WHEN sm.est_reussie = 1 THEN 1 ELSE 0 END), 0) AS missions_reussies
       FROM participation_jeu p
       JOIN joueurs j ON j.id = p.id_joueur
       LEFT JOIN suivi_missions sm ON sm.id_jeu = p.id_jeu AND sm.id_joueur = p.id_joueur
       WHERE p.id_jeu = ? AND p.id_joueur = ?
       GROUP BY p.id_joueur, p.role, p.etat, j.nom, j.photo`,
      [idJeu, idMort]
    );
    const participant = participantRows[0]
      ? {
          ...participantRows[0],
          total_missions: Number(participantRows[0].total_missions),
          missions_reussies: Number(participantRows[0].missions_reussies),
        }
      : null;

    const payload = { id_jeu: Number(idJeu), id_joueur: Number(idMort), participant };
    io.to('room:admin').emit('player:eliminated', payload);
    io.to(`player:${idMort}`).emit(syncEtatAffiche ? 'player:eliminated' : 'player:killed', payload);
  }

  await notifierMedecins(idJeu);

  // Met à jour cibles et cooldowns sur tous les Imposteurs vivants (sans révéler la mort au Projecteur).
  await notifierTousImposteursVivants(db, idJeu, { inclureCibles: true });
}

/**
 * Récupère les infos du partenaire amoureux pour l'interface joueur.
 */
async function chargerPartenaireAmoureux(db, idJeu, idJoueur) {
  const rows = await query(
    db,
    `SELECT j.id, j.nom, j.photo, p.etat
     FROM participation_jeu moi
     JOIN joueurs j ON j.id = moi.id_partenaire_amoureux
     JOIN participation_jeu p ON p.id_jeu = moi.id_jeu AND p.id_joueur = j.id
     WHERE moi.id_jeu = ? AND moi.id_joueur = ? AND moi.role = 'amoureux'`,
    [idJeu, idJoueur]
  );
  return rows[0] || null;
}

module.exports = {
  ROLES_BLOQUES_PENDANT_CONSEIL_SABOTAGE,
  compterSlotsRolesSpeciaux,
  distribuerRolesAvecPaires,
  lierPairesAmoureux,
  synchroniserPairesAmoureux,
  chargerDescriptionRole,
  capacitesRoleDisponibles,
  appliquerMort,
  notifierMortsApresElimination,
  notifierMortTapageur,
  chargerPartenaireAmoureux,
};
