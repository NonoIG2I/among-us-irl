const { Server } = require('socket.io');
const registerPlayerHandlers = require('./player.handler');
const registerAdminHandlers = require('./admin.handler');
const registerProjectorHandlers = require('./projector.handler');

let io = null;

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: '*' },
    // Tolérance mobile : veille écran / changement de réseau (évite les faux disconnect).
    pingInterval: 25000,
    pingTimeout: 60000,
  });

  io.on('connection', (socket) => {
    console.log(`[Socket] Connexion : ${socket.id}`);

    registerPlayerHandlers(io, socket);
    registerAdminHandlers(io, socket);
    registerProjectorHandlers(io, socket);

    socket.on('disconnect', (reason) => {
      console.log(`[Socket] Déconnexion : ${socket.id} (${reason})`);
    });
  });

  console.log('[Socket] Socket.io initialisé');
  return io;
}

function getIO() {
  if (!io) {
    throw new Error('Socket.io n\'est pas initialisé. Appelez initSocket() d\'abord.');
  }
  return io;
}

module.exports = initSocket;
module.exports.getIO = getIO;
