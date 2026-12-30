const path = require('path');
const express = require('express');
const routes = require('../routes');
const sessionMiddleware = require('./session');

function createApp() {
  const app = express();

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(sessionMiddleware);

  // Assets statiques (CSS, JS client, images) — cache autorisé
  app.use(express.static(path.join(__dirname, '../../public')));

  app.use(routes);

  // Gestionnaire d'erreurs global
  app.use((err, _req, res, _next) => {
    console.error('[Express] Erreur :', err);
    res.status(err.status || 500).json({
      error: process.env.NODE_ENV === 'production'
        ? 'Erreur interne du serveur'
        : err.message,
    });
  });

  return app;
}

module.exports = createApp;
