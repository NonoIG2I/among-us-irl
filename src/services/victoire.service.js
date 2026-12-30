const { getDb } = require('../config/database');
const { getIO } = require('../sockets');
const { query } = require('../utils/db.util');

/**
 * Fonction globale de vérification des conditions de victoire — LA seule source de
 * vérité, appelée à exactement 3 moments distincts (cf. ARCHITECTURE.md) :
 *   1. Après validation d'une mission (Barre Globale à 100% → Victoire Crewmates).
 *   2. Après un Kill d'Imposteur (Imposteurs en vie >= Autres en vie → Victoire Imposteurs).
 *   3. À la fin du Conseil (après les éjections par vote, les conditions ci-dessus).
 *   4. Les 2 Amoureux survivent parmi les 4 derniers joueurs en vie → Victoire Amoureux.
 *   5. Plus aucun Imposteur en vie + les 2 Amoureux survivants → Victoire Amoureux.
 *      Sinon (imposteur mort, amoureux absents ou décédés) → Victoire Crewmates.
 *   Les missions à 100% restent prioritaires : tout le monde gagne ensemble (écran Crewmates).
 *
 * Ne fait STRICTEMENT rien (retourne `null`) si la partie n'est plus `en_cours` (déjà
 * terminée, ou introuvable) — évite les doubles déclarations de victoire en cas
 * d'appels concurrents (ex. dernier kill + fin de conseil presque simultanés).
 *
 * En cas de victoire : passe `jeu.statut` à `termine`, renseigne `jeu.resultat`,
 * émet `game:ended` (avec la liste des avatars gagnants) à TOUT le monde — chaque
 * écran (sauf Admin) affiche alors l'image de victoire correspondante. Retourne le
 * payload émis (ou `null` si aucune condition de victoire n'est remplie).
 */
async function verifierEtDeclarerVictoire(idJeu) {
  const db = getDb();

  const jeuRows = await query(db, "SELECT id FROM jeu WHERE id = ? AND statut = 'en_cours'", [idJeu]);
  if (jeuRows.length === 0) return null;

  const participants = await query(
    db,
    'SELECT id_joueur, role, etat FROM participation_jeu WHERE id_jeu = ?',
    [idJeu]
  );

  const imposteurs = participants.filter((p) => p.role === 'imposteur');
  const imposteursVivants = imposteurs.filter((p) => p.etat === 'en vie').length;
  const autresVivants = participants.filter((p) => p.role !== 'imposteur' && p.etat === 'en vie').length;
  const amoureux = participants.filter((p) => p.role === 'amoureux');
  const amoureuxVivants = amoureux.filter((p) => p.etat === 'en vie').length;
  const totalVivants = participants.filter((p) => p.etat === 'en vie').length;
  const coupleAmoureuxComplet = amoureux.length === 2 && amoureuxVivants === 2;

  const globalRows = await query(
    db,
    `SELECT COUNT(*) AS total, COALESCE(SUM(sm.est_reussie), 0) AS reussies
     FROM suivi_missions sm
     JOIN participation_jeu p ON p.id_jeu = sm.id_jeu AND p.id_joueur = sm.id_joueur
     WHERE sm.id_jeu = ? AND p.role != 'imposteur'`,
    [idJeu]
  );
  const totalMissionsGlobal = Number(globalRows[0].total);
  const reussiesMissionsGlobal = Number(globalRows[0].reussies);
  const barreGlobaleComplete = totalMissionsGlobal > 0 && reussiesMissionsGlobal === totalMissionsGlobal;

  // Victoire Crewmates : barre globale à 100% → tout le monde gagne (amoureux inclus
  // dans les avatars via `role != 'imposteur'`).
  if (barreGlobaleComplete) {
    return declarerVictoire(db, idJeu, 'crewmates');
  }

  // Victoire Amoureux : les deux survivent parmi les 4 derniers (ex. 2 amoureux +
  // 1 crewmate + 1 imposteur → victoire du couple, pas continuation de la partie).
  if (coupleAmoureuxComplet && totalVivants <= 4) {
    return declarerVictoire(db, idJeu, 'amoureux');
  }

  // Plus d'Imposteur en vie : les 2 Amoureux survivants remportent la partie,
  // sinon victoire Crewmates classique.
  if (imposteurs.length > 0 && imposteursVivants === 0) {
    if (coupleAmoureuxComplet) {
      return declarerVictoire(db, idJeu, 'amoureux');
    }
    return declarerVictoire(db, idJeu, 'crewmates');
  }

  // Victoire Imposteurs : ils sont au moins aussi nombreux en vie que tous les autres.
  if (imposteursVivants > 0 && imposteursVivants >= autresVivants) {
    return declarerVictoire(db, idJeu, 'imposteurs');
  }

  return null;
}

/**
 * Force la victoire d'un camp sans passer par les conditions automatiques — utilisé
 * par le bouton manuel Admin "Victoire Imposteurs (Sabotage non réparé)".
 */
async function declarerVictoireManuelle(idJeu, resultat) {
  const db = getDb();
  const jeuRows = await query(db, "SELECT id FROM jeu WHERE id = ? AND statut = 'en_cours'", [idJeu]);
  if (jeuRows.length === 0) return null;
  return declarerVictoire(db, idJeu, resultat);
}

async function declarerVictoire(db, idJeu, resultat) {
  await query(db, "UPDATE jeu SET statut = 'termine', resultat = ?, en_conseil = 0, phase_conseil = NULL WHERE id = ?", [resultat, idJeu]);

  const filtreRole =
    resultat === 'imposteurs'
      ? "p.role = 'imposteur'"
      : resultat === 'amoureux'
        ? "p.role = 'amoureux'"
        : "p.role != 'imposteur'";
  const victors = await query(
    db,
    `SELECT j.id, j.nom, j.photo
     FROM participation_jeu p
     JOIN joueurs j ON j.id = p.id_joueur
     WHERE p.id_jeu = ? AND ${filtreRole}
     ORDER BY j.nom ASC`,
    [idJeu]
  );

  const payload = { id_jeu: Number(idJeu), resultat, victors };
  getIO().emit('game:ended', payload);
  return payload;
}

module.exports = { verifierEtDeclarerVictoire, declarerVictoireManuelle };
