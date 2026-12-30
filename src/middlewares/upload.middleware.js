const path = require('path');
const fs = require('fs');
const multer = require('multer');

const AVATARS_DIR = path.join(__dirname, '../../public/img/avatars');
const MISSIONS_DIR = path.join(__dirname, '../../public/img/missions');

// S'assure que les dossiers de destination existent (utile au premier démarrage).
[AVATARS_DIR, MISSIONS_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

function fileFilter(_req, file, cb) {
  const allowed = /\.(jpe?g|png|gif|webp)$/i;
  if (!allowed.test(path.extname(file.originalname))) {
    return cb(new Error('Format d\'image non supporté (jpg, png, gif, webp uniquement).'));
  }
  cb(null, true);
}

const avatarStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    cb(null, AVATARS_DIR);
  },
  filename(_req, file, cb) {
    // Nom unique : timestamp + suffixe aléatoire pour éviter toute collision.
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `avatar-${uniqueSuffix}${path.extname(file.originalname).toLowerCase()}`);
  },
});

const uploadAvatar = multer({
  storage: avatarStorage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 Mo max
});

const missionStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    cb(null, MISSIONS_DIR);
  },
  filename(_req, file, cb) {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `mission-${uniqueSuffix}${path.extname(file.originalname).toLowerCase()}`);
  },
});

// L'image d'une mission est optionnelle (`donnees.image_globale` peut valoir null) :
// on ne rend donc jamais ce champ obligatoire, `req.file` sera simplement absent si rien n'est envoyé.
const uploadMission = multer({
  storage: missionStorage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 Mo max
});

module.exports = { uploadAvatar, uploadMission, AVATARS_DIR, MISSIONS_DIR };
