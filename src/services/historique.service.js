const { journalerMort, listerMortsDetective } = require('./journal.service');

/** @deprecated Utiliser journal.service.js */
async function enregistrerAction(db, idJeu, idJoueur, action) {
  await journalerMort(db, idJeu, idJoueur, action);
}

async function listerHistoriqueMorts(idJeu) {
  return listerMortsDetective(idJeu);
}

module.exports = { enregistrerAction, listerHistoriqueMorts };
