/**
 * Gestion des événements Socket.io côté admin.
 */
function registerAdminHandlers(io, socket) {
  // Room dédiée : permet de cibler le Tableau de bord Live (ex. lors d'un Kill
  // Imposteur en pleine partie) sans jamais diffuser l'info au Projecteur ou aux
  // autres joueurs.
  socket.on('admin:join', (data) => {
    socket.join('room:admin');
    console.log(`[Admin] join — socket ${socket.id}`, data);
  });

  socket.on('journal:join', (data) => {
    socket.join('room:journal');
    socket.join('room:admin');
    console.log(`[Journal] join — socket ${socket.id}`, data);
  });

  // Émis par le client une fois que PUT /api/jeu/:id/lancer a répondu avec succès
  // (le statut `en_cours` est déjà en BDD). On rediffuse à tout le monde (admin,
  // projecteur, joueurs) pour basculer l'affichage sans rechargement de page.
  socket.on('admin:start-game', (data) => {
    const idJeu = data && data.id_jeu;
    console.log(`[Admin] admin:start-game — partie #${idJeu}`);
    io.emit('game:started', { id_jeu: idJeu });
  });

  // `game:ended` et `player:eliminated` sont émis directement par jeu.controller.js
  // via getIO() dès que la BDD est mise à jour, sans passer par ce handler.
  // Ce log permet de tracer l'événement côté serveur si besoin.
  socket.on('admin:end-game', (data) => {
    console.log(`[Admin] admin:end-game (ignoré, terminaison gérée côté API) — socket ${socket.id}`, data);
  });
}

module.exports = registerAdminHandlers;
