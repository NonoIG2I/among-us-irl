/**
 * Enrobe `db.query` (callback, style `mysql2`) dans une Promise pour pouvoir écrire
 * des algorithmes en async/await, partagé par tous les contrôleurs et services.
 */
function query(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (err, results) => {
      if (err) return reject(err);
      resolve(results);
    });
  });
}

module.exports = { query };
