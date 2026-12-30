const path = require('path');
const fs = require('fs').promises;
const QRCode = require('qrcode');
const { getPublicBaseUrl } = require('../config/publicUrl');
const { getDb } = require('../config/database');
const { listerPostesActifs } = require('../services/postesReparation.service');

const VIEWS_DIR = path.join(__dirname, '../../views');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function genererQrDataUrl(url) {
  return QRCode.toDataURL(url, {
    width: 320,
    margin: 2,
    color: { dark: '#000000', light: '#ffffff' },
  });
}

function home(_req, res) {
  res.sendFile(path.join(VIEWS_DIR, 'index.html'));
}

function player(_req, res) {
  res.sendFile(path.join(VIEWS_DIR, 'player', 'index.html'));
}

function admin(_req, res) {
  res.sendFile(path.join(VIEWS_DIR, 'admin', 'index.html'));
}

function projector(_req, res) {
  res.sendFile(path.join(VIEWS_DIR, 'projector', 'index.html'));
}

function securite(_req, res) {
  res.sendFile(path.join(VIEWS_DIR, 'security', 'index.html'));
}

function journal(_req, res) {
  res.sendFile(path.join(VIEWS_DIR, 'admin', 'journal.html'));
}

function journalArchive(_req, res) {
  res.sendFile(path.join(VIEWS_DIR, 'admin', 'journal-archive.html'));
}

function adminCameras(_req, res) {
  res.sendFile(path.join(VIEWS_DIR, 'admin', 'cameras.html'));
}

/** Page publique : QR code + URL amongus.local pour les joueurs. */
async function acces(_req, res) {
  try {
    const baseUrl = getPublicBaseUrl();
    const qrDataUrl = await genererQrDataUrl(baseUrl);
    const template = await fs.readFile(path.join(VIEWS_DIR, 'acces', 'index.html'), 'utf8');
    const html = template
      .replaceAll('{{BASE_URL}}', baseUrl)
      .replaceAll('{{QR_DATA_URL}}', qrDataUrl);
    res.type('html').send(html);
  } catch (err) {
    console.error('[pages.controller] Erreur page /acces :', err);
    res.status(500).send('Impossible de générer la page d\'accès.');
  }
}

/** Page admin : 5 QR codes fixes à imprimer pour la réparation caméras IRL. */
async function adminPostesReparation(_req, res) {
  try {
    const db = getDb();
    const baseUrl = getPublicBaseUrl();
    const postes = await listerPostesActifs(db);

    const cartes = await Promise.all(
      postes.map(async (poste) => {
        const scanUrl = `${baseUrl}/reparation/camera/${poste.token}`;
        const qrDataUrl = await genererQrDataUrl(scanUrl);
        return `
          <article class="poste-card">
            <p class="poste-card__label">${escapeHtml(poste.label)}</p>
            <img class="poste-card__qr" src="${qrDataUrl}" alt="QR ${escapeHtml(poste.label)}">
            <p class="poste-card__url">${escapeHtml(scanUrl)}</p>
          </article>`;
      })
    );

    const template = await fs.readFile(path.join(VIEWS_DIR, 'admin', 'postes-reparation.html'), 'utf8');
    const html = template
      .replaceAll('{{BASE_URL}}', escapeHtml(baseUrl))
      .replaceAll('{{POSTES_GRID}}', cartes.join('\n'));
    res.type('html').send(html);
  } catch (err) {
    console.error('[pages.controller] Erreur page /admin/postes-reparation :', err);
    res.status(500).send('Impossible de générer les QR codes de réparation.');
  }
}

function scanReparationCamera(req, res) {
  const { token } = req.params;

  // Session absente (autre navigateur / onglet appareil photo) → login puis retour ici.
  if (!req.session.joueur) {
    const next = encodeURIComponent(`/reparation/camera/${token}`);
    return res.redirect(`/?next=${next}`);
  }
  if (req.session.joueur.Admin === 1) {
    return res.redirect('/admin');
  }

  res.sendFile(path.join(VIEWS_DIR, 'reparation', 'camera.html'));
}

module.exports = {
  home,
  player,
  admin,
  projector,
  securite,
  journal,
  journalArchive,
  adminCameras,
  acces,
  adminPostesReparation,
  scanReparationCamera,
};
