/**
 * Gestion des événements Socket.io côté projecteur (affichage public).
 *
 * Le projecteur est purement passif : il écoute `game:started`, `game:ended`,
 * `mission:updated`, `mission:validated:admin`, `sabotage:started`/`sabotage:ended` et les
 * événements `council:*` (tous émis par les contrôleurs via `getIO()`) pour mettre
 * à jour la barre globale, la grille des joueurs et les écrans de Conseil / Victoire
 * sans jamais recharger la page. Il n'émet lui-même que `projector:join` à la
 * connexion. Il ne reçoit JAMAIS `player:eliminated` (kill Imposteur ou élimination
 * admin en pleine partie) : les morts restent affichées "en vie" jusqu'au prochain
 * Conseil (cf. `jeu.controller.js#eliminerJoueur`, `player.controller.js#kill`).
 */
function registerProjectorHandlers(io, socket) {
  socket.on('projector:join', (data) => {
    socket.join('room:projector');
    console.log(`[Projector] join — socket ${socket.id}`, data);
  });
}

module.exports = registerProjectorHandlers;
