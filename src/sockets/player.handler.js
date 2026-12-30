/**
 * Gestion des événements Socket.io côté joueur (smartphone).
 *
 * `player:join` fait rejoindre au socket la room `player:<id_joueur>` : c'est ce qui
 * permet aux contrôleurs de cibler PRÉCISÉMENT ce joueur (écran rouge lors d'un Kill,
 * mise à jour de la modale "Outils" du Médecin...) sans jamais faire de `io.emit`
 * global qui révélerait l'information à tout le monde (Projecteur compris).
 *
 * Les événements de jeu (`mission:updated`, `player:eliminated`, `sabotage:started`,
 * `sabotage:ended`, `council:*`) sont émis directement par `player.controller.js` / `jeu.controller.js`
 * via `getIO()` une fois la BDD mise à jour avec succès. Ce handler se contente de
 * gérer les rooms et de tracer la connexion/déconnexion du téléphone.
 */
function registerPlayerHandlers(io, socket) {
  socket.on('player:join', (data) => {
    const idJoueur = data && data.id_joueur;
    if (idJoueur) {
      socket.join(`player:${idJoueur}`);
    }
    console.log(`[Player] join — socket ${socket.id} (joueur #${idJoueur})`);
  });

  socket.on('player:disconnect', () => {
    console.log(`[Player] disconnect — socket ${socket.id}`);
  });
}

module.exports = registerPlayerHandlers;
