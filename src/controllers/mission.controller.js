const fs = require('fs');
const path = require('path');
const { getDb } = require('../config/database');
const { MISSIONS_DIR } = require('../middlewares/upload.middleware');

const TYPES_VALIDES = ['question_reponse', 'qcm', 'multi_reponses', 'validation_admin'];

/**
 * Reconstruit un objet JS à partir de la colonne `donnees` (mysql2 renvoie déjà un objet
 * pour une colonne JSON, mais on sécurise le cas où elle serait renvoyée en chaîne).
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
 * Construit l'objet `donnees` à insérer/mettre à jour en BDD, selon le `type_mission`,
 * en respectant la structure JSON déjà présente dans l'export SQL (`amongus.sql`).
 */
function construireDonnees(type_mission, body, imageGlobale) {
  const consigne = (body.consigne || '').trim();

  switch (type_mission) {
    case 'question_reponse':
      return {
        consigne,
        image_globale: imageGlobale,
        reponse_attendue: (body.reponse_attendue_simple || '').trim(),
      };

    case 'qcm': {
      let options = [];
      try {
        options = JSON.parse(body.options || '[]');
      } catch (e) {
        options = [];
      }

      return {
        consigne,
        image_globale: imageGlobale,
        reponse_attendue: (body.reponse_attendue_qcm || '').trim(),
        options: options.map((option) => ({
          id: option.id,
          texte: (option.texte || '').trim(),
          image_option: null,
        })),
      };
    }

    case 'multi_reponses': {
      let elements = [];
      try {
        elements = JSON.parse(body.elements || '[]');
      } catch (e) {
        elements = [];
      }

      return {
        consigne,
        image_globale: imageGlobale,
        elements: elements.map((element) => ({
          label: (element.label || '').trim(),
          image_specifique: null,
          reponse_attendue: (element.reponse_attendue || '').trim(),
        })),
      };
    }

    case 'validation_admin':
      // Pas de code partageable : la validation est accordée manuellement par l'animateur.
      return {
        consigne,
        image_globale: imageGlobale,
      };

    default:
      return {};
  }
}

/**
 * Vérifie qu'un chemin d'image est bien géré par l'upload des missions (dossier
 * `public/img/missions/`), afin de ne jamais supprimer par erreur une image d'export SQL
 * placée manuellement ailleurs dans `public/img/`.
 */
function estImageGeree(imagePath) {
  return !!imagePath && imagePath.startsWith('/img/missions/');
}

function supprimerImageSiGeree(imagePath) {
  if (!estImageGeree(imagePath)) return;
  fs.unlink(path.join(MISSIONS_DIR, path.basename(imagePath)), () => {});
}

/**
 * Liste tous les défis (utilisé par l'onglet "Gestion des Missions").
 */
function listMissions(_req, res) {
  const db = getDb();

  db.query('SELECT id, titre, type_mission, donnees FROM defis ORDER BY id DESC', (err, results) => {
    if (err) {
      return res.status(500).json({ success: false, message: 'Erreur serveur' });
    }

    const missions = results.map((row) => ({ ...row, donnees: parserDonnees(row.donnees) }));
    res.json({ success: true, missions });
  });
}

/**
 * Crée une mission. Le contenu de `donnees` dépend du `type_mission` choisi.
 * Si aucune image n'est envoyée, `image_globale` reste `null`.
 */
function createMission(req, res) {
  const { titre, type_mission } = req.body;

  if (!titre || !titre.trim() || !TYPES_VALIDES.includes(type_mission)) {
    return res.status(400).json({ success: false, message: 'Titre et type de mission valides requis.' });
  }

  const imageGlobale = req.file ? `/img/missions/${req.file.filename}` : null;
  const donnees = construireDonnees(type_mission, req.body, imageGlobale);
  const db = getDb();

  db.query(
    'INSERT INTO defis (titre, type_mission, donnees) VALUES (?, ?, ?)',
    [titre.trim(), type_mission, JSON.stringify(donnees)],
    (err, result) => {
      if (err) {
        return res.status(500).json({ success: false, message: 'Erreur serveur' });
      }

      res.status(201).json({
        success: true,
        mission: { id: result.insertId, titre: titre.trim(), type_mission, donnees },
      });
    }
  );
}

/**
 * Met à jour une mission. Si une nouvelle image est envoyée, l'ancienne (si gérée par
 * l'upload missions) est supprimée du disque. Le champ `remove_image=1` permet de retirer
 * l'image existante sans en fournir de nouvelle.
 */
function updateMission(req, res) {
  const { id } = req.params;
  const { titre, type_mission } = req.body;

  if (!titre || !titre.trim() || !TYPES_VALIDES.includes(type_mission)) {
    return res.status(400).json({ success: false, message: 'Titre et type de mission valides requis.' });
  }

  const db = getDb();

  db.query('SELECT donnees FROM defis WHERE id = ?', [id], (err, rows) => {
    if (err) {
      return res.status(500).json({ success: false, message: 'Erreur serveur' });
    }
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Mission introuvable' });
    }

    const ancienneDonnees = parserDonnees(rows[0].donnees);
    const ancienneImage = ancienneDonnees.image_globale || null;

    let imageGlobale = ancienneImage;
    if (req.file) {
      imageGlobale = `/img/missions/${req.file.filename}`;
    } else if (req.body.remove_image === '1') {
      imageGlobale = null;
    }

    const donnees = construireDonnees(type_mission, req.body, imageGlobale);

    db.query(
      'UPDATE defis SET titre = ?, type_mission = ?, donnees = ? WHERE id = ?',
      [titre.trim(), type_mission, JSON.stringify(donnees), id],
      (updateErr) => {
        if (updateErr) {
          return res.status(500).json({ success: false, message: 'Erreur serveur' });
        }

        // Nettoyage de l'ancienne image seulement si elle a été remplacée ou retirée.
        if (imageGlobale !== ancienneImage) {
          supprimerImageSiGeree(ancienneImage);
        }

        res.json({ success: true, mission: { id: Number(id), titre: titre.trim(), type_mission, donnees } });
      }
    );
  });
}

/**
 * Supprime une mission ainsi que son image associée (si gérée par l'upload missions).
 */
function deleteMission(req, res) {
  const { id } = req.params;
  const db = getDb();

  db.query('SELECT donnees FROM defis WHERE id = ?', [id], (err, rows) => {
    if (err) {
      return res.status(500).json({ success: false, message: 'Erreur serveur' });
    }
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Mission introuvable' });
    }

    const donnees = parserDonnees(rows[0].donnees);

    db.query('DELETE FROM defis WHERE id = ?', [id], (deleteErr) => {
      if (deleteErr) {
        return res.status(500).json({ success: false, message: 'Erreur serveur' });
      }

      supprimerImageSiGeree(donnees.image_globale);

      res.json({ success: true });
    });
  });
}

module.exports = { listMissions, createMission, updateMission, deleteMission };
