const { getDb } = require('../config/database');
const { getIO } = require('../sockets');
const { query } = require('../utils/db.util');
const { LIBELLES_CAUSE_MORT } = require('./journal.service');

function formaterHeure(heure) {
  if (!heure) return '';
  const date = heure instanceof Date ? heure : new Date(heure);
  if (Number.isNaN(date.getTime())) return String(heure);
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function libelleSabotage(action) {
  const libelles = {
    'sabotage:demarre': 'Sabotage déclenché',
    'sabotage:resolu': 'Sabotage résolu',
    'sabotage:resolu_ingenieur': 'Sabotage réparé (Ingénieur)',
    'cameras:brouillees': 'Caméras brouillées',
    'cameras:reparees': 'Caméras réparées',
    'cameras:reparees_ingenieur': 'Caméras réparées (Ingénieur)',
  };
  return libelles[action] || action;
}

function mapperMort(row) {
  return {
    id: row.id,
    nom: row.nom,
    heure: row.heure,
    cause: LIBELLES_CAUSE_MORT[row.action] || LIBELLES_CAUSE_MORT['mort:inconnue'],
  };
}

/**
 * Construit le dossier d'enquête du Détective, organisé par Conseil terminé.
 */
async function construireDossierDetective(idJeu) {
  const db = getDb();

  const termines = await query(
    db,
    `SELECT id, heure, conseil_numero
     FROM journal_partie
     WHERE id_jeu = ? AND action = 'conseil:termine'
     ORDER BY heure ASC`,
    [idJeu]
  );

  const appeles = await query(
    db,
    `SELECT j.id, j.heure, j.message, j.conseil_numero, j.id_acteur, sj.nom AS nom_appelant
     FROM journal_partie j
     LEFT JOIN joueurs sj ON sj.id = j.id_acteur
     WHERE j.id_jeu = ? AND j.action = 'conseil:appele'
     ORDER BY j.heure ASC`,
    [idJeu]
  );

  const rounds = [];

  for (let i = 0; i < termines.length; i += 1) {
    const termine = termines[i];
    const conseilNumero = termine.conseil_numero || (i + 1);

    const mortsParams = [idJeu, conseilNumero];
    let mortsSql = `
      SELECT j.id, j.action, j.heure, sj.nom AS nom
      FROM journal_partie j
      JOIN joueurs sj ON sj.id = j.id_joueur
      WHERE j.id_jeu = ? AND j.categorie = 'mort' AND j.visible_detective = 1
        AND j.conseil_numero = ?
      ORDER BY j.heure ASC`;

    const morts = (await query(db, mortsSql, mortsParams)).map(mapperMort);

    const sabotages = (await query(
      db,
      `SELECT action, message, heure FROM journal_partie
       WHERE id_jeu = ? AND categorie IN ('sabotage', 'cameras') AND conseil_numero = ?
       ORDER BY heure ASC`,
      [idJeu, conseilNumero]
    )).map((row) => ({
      heure: row.heure,
      libelle: libelleSabotage(row.action),
      message: row.message,
    }));

    const conseil = appeles.find((a) => a.conseil_numero === conseilNumero)
      || appeles[i]
      || null;

    const votesRows = await query(
      db,
      `SELECT v.id_votant, v.id_cible,
              jv.nom AS nom_votant, jc.nom AS nom_cible
       FROM votes_conseil v
       JOIN joueurs jv ON jv.id = v.id_votant
       LEFT JOIN joueurs jc ON jc.id = v.id_cible
       WHERE v.id_jeu = ? AND v.conseil_numero = ?
       ORDER BY jv.nom ASC`,
      [idJeu, conseilNumero]
    );

    const voteJournal = await query(
      db,
      `SELECT action, message, heure FROM journal_partie
       WHERE id_jeu = ? AND categorie = 'vote' AND conseil_numero = ?
       ORDER BY heure DESC LIMIT 1`,
      [idJeu, conseilNumero]
    );

    const votes = votesRows.map((v) => ({
      votant: v.nom_votant,
      cible: v.id_cible == null ? 'Passer' : v.nom_cible,
    }));

    rounds.push({
      conseil_numero: conseilNumero,
      periode_label: `Conseil n°${conseilNumero}`,
      conseil: conseil
        ? {
          heure: conseil.heure,
          message: conseil.message,
          appelant: conseil.nom_appelant || null,
        }
        : null,
      morts,
      sabotages,
      vote: {
        resume: voteJournal[0]?.message || (votes.length ? `${votes.length} vote(s) enregistré(s)` : 'Aucun vote'),
        votes,
      },
    });
  }

  const historiqueMorts = (await query(
    db,
    `SELECT j.id, j.action, j.heure, j.conseil_numero, sj.nom AS nom
     FROM journal_partie j
     JOIN joueurs sj ON sj.id = j.id_joueur
     WHERE j.id_jeu = ? AND j.categorie = 'mort' AND j.visible_detective = 1
     ORDER BY j.heure ASC`,
    [idJeu]
  )).map(mapperMort);

  return { rounds, historique_morts: historiqueMorts };
}

/** Notifie les Détecteurs vivants que le dossier a été mis à jour. */
async function notifierDetectives(idJeu) {
  const db = getDb();
  const detectives = await query(
    db,
    "SELECT id_joueur FROM participation_jeu WHERE id_jeu = ? AND role = 'detective' AND etat = 'en vie'",
    [idJeu]
  );
  if (detectives.length === 0) return;

  const dossier = await construireDossierDetective(idJeu);
  const io = getIO();
  detectives.forEach(({ id_joueur: idDetective }) => {
    io.to(`player:${idDetective}`).emit('detective:dossier-updated', {
      id_jeu: Number(idJeu),
      dossier,
    });
  });
}

module.exports = {
  construireDossierDetective,
  notifierDetectives,
  formaterHeure,
};
