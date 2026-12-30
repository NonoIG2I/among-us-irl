require('dotenv').config();

const http = require('http');
const createApp = require('./src/config/express');
const { initDatabase, closeDatabase } = require('./src/config/database');
const initSocket = require('./src/sockets');
const { getPublicBaseUrl, getPublicPort } = require('./src/config/publicUrl');

const PORT = getPublicPort();

async function start() {
  await initDatabase();

  const app = createApp();
  const server = http.createServer(app);

  initSocket(server);

  server.listen(PORT, '0.0.0.0', () => {
    const baseUrl = getPublicBaseUrl();
    const portSuffix = PORT === 80 ? '' : `:${PORT}`;

    console.log('[Among Us IRL] Serveur démarré');
    console.log(`  Connexion       : ${baseUrl}/`);
    console.log(`  QR code         : ${baseUrl}/acces`);
    console.log(`  Local           : http://localhost${portSuffix}/`);

    if (PORT < 1024 && process.getuid && process.getuid() !== 0) {
      console.warn('[Among Us IRL] Port < 1024 : relance avec sudo si "permission denied".');
    }
    if (!process.env.SERVER_IP && !process.env.PUBLIC_URL) {
      console.log('  Astuce          : fixe SERVER_IP dans .env pour un QR code stable (cf. docs/GUIDE-IRL.md)');
    }
  });

  const shutdown = async () => {
    console.log('[Among Us IRL] Arrêt du serveur...');
    server.close();
    await closeDatabase();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[Among Us IRL] Erreur au démarrage :', err);
  process.exit(1);
});
