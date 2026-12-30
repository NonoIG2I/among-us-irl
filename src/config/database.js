const mysql = require('mysql2');

let db = null;

/**
 * Initialise la connexion MySQL (même mécanisme que l'ancien projet).
 * Utilise createConnection + db.connect() en callback.
 */
function initDatabase() {
  return new Promise((resolve, reject) => {
    db = mysql.createConnection({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_NAME,
    });

    db.connect((err) => {
      if (err) {
        console.error('❌ Erreur MySQL :', err);
        return reject(err);
      }
      console.log('✅ Connecté à la BDD Among Us IRL !');
      resolve();
    });
  });
}

function getDb() {
  if (!db) {
    throw new Error('La connexion MySQL n\'est pas initialisée. Appelez initDatabase() d\'abord.');
  }
  return db;
}

function closeDatabase() {
  return new Promise((resolve) => {
    if (!db) return resolve();
    db.end(() => {
      db = null;
      console.log('[DB] Connexion MySQL fermée');
      resolve();
    });
  });
}

module.exports = { initDatabase, getDb, closeDatabase };
