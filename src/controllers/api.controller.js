const { getDb } = require('../config/database');

function healthCheck(_req, res) {
  const db = getDb();

  db.query('SELECT 1', (err) => {
    if (err) {
      return res.status(500).json({
        status: 'error',
        database: 'disconnected',
        message: err.message,
      });
    }

    res.json({
      status: 'ok',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  });
}

module.exports = { healthCheck };
