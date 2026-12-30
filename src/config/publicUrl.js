const os = require('os');

const VIRTUAL_IFACE = /^(docker|br-|veth|virbr|utun|tun|tap|vmnet|vboxnet|lo)/i;

/** IP locale du PC (WiFi/Ethernet), exclut localhost, Docker et VPN. */
function detectLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const [name, entries] of Object.entries(interfaces)) {
    if (VIRTUAL_IFACE.test(name)) continue;
    for (const entry of entries || []) {
      // family peut valoir 4 (number) selon la version de Node
      const isV4 = entry.family === 'IPv4' || entry.family === 4;
      if (isV4 && !entry.internal) {
        return entry.address;
      }
    }
  }
  return 'localhost';
}

function getPublicPort() {
  return Number(process.env.PORT) || 3000;
}

/**
 * URL affichée aux joueurs (QR code /acces).
 * Priorité : PUBLIC_URL → SERVER_IP + PORT → IP détectée automatiquement.
 */
function getPublicBaseUrl() {
  if (process.env.PUBLIC_URL) {
    return process.env.PUBLIC_URL.replace(/\/$/, '');
  }

  const ip = process.env.SERVER_IP || detectLocalIp();
  const port = getPublicPort();
  const suffix = port === 80 ? '' : `:${port}`;
  return `http://${ip}${suffix}`;
}

module.exports = { getPublicPort, getPublicBaseUrl, detectLocalIp };
