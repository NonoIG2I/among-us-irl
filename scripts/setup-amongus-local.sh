#!/usr/bin/env bash
# Configure le PC serveur pour répondre en http://amongus.local sur le réseau WiFi local.
set -euo pipefail

echo "=== Among Us IRL — configuration amongus.local ==="
echo ""

if [[ "${EUID:-0}" -ne 0 ]]; then
  echo "Relance ce script avec sudo :"
  echo "  sudo bash scripts/setup-amongus-local.sh"
  exit 1
fi

HOSTNAME_CIBLE="${1:-amongus}"

echo "→ Nom d'hôte : ${HOSTNAME_CIBLE}"
hostnamectl set-hostname "${HOSTNAME_CIBLE}"

if command -v apt-get >/dev/null 2>&1; then
  echo "→ Installation Avahi (mDNS) si nécessaire..."
  apt-get update -qq
  apt-get install -y avahi-daemon avahi-utils
elif command -v dnf >/dev/null 2>&1; then
  echo "→ Installation Avahi (mDNS) si nécessaire..."
  dnf install -y avahi avahi-tools
else
  echo "⚠ Installe manuellement avahi-daemon pour ton système."
fi

if systemctl is-enabled avahi-daemon >/dev/null 2>&1 || systemctl list-unit-files | grep -q avahi-daemon; then
  systemctl enable avahi-daemon
  systemctl restart avahi-daemon
fi

echo ""
echo "✅ Terminé."
echo ""
echo "Vérifie depuis un autre appareil sur le même WiFi :"
echo "  ping ${HOSTNAME_CIBLE}.local"
echo ""
echo "Puis lance le serveur (port 80 dans .env) :"
echo "  sudo npm start"
echo ""
echo "Page QR code pour les joueurs :"
echo "  http://${HOSTNAME_CIBLE}.local/acces"
