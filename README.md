# 🕵️ Among Us IRL

> Jouez à *Among Us* dans la vraie vie : chaque joueur utilise son smartphone, l'animateur pilote la partie depuis un tableau de bord, et une **Salle de Sécurité** diffuse de vraies caméras en direct. Tout est synchronisé en temps réel.

![Node.js](https://img.shields.io/badge/Node.js-20-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express)
![Socket.io](https://img.shields.io/badge/Socket.io-4-010101?logo=socket.io)
![MySQL](https://img.shields.io/badge/MySQL-8-4479A1?logo=mysql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-compose-2496ED?logo=docker&logoColor=white)

Application web **locale** (réseau WiFi de la soirée, aucun cloud) conçue et utilisée pour de vraies parties IRL.

## ✨ Fonctionnalités

- **Interface joueur mobile** : rôle secret, missions, kill, sabotage, vote — sans rien installer (QR code d'accès).
- **Panneau animateur** : création de partie, choix des rôles et missions, tableau de bord live, validation/élimination manuelles, journal de partie.
- **Projecteur** : grand écran commun (progression globale, alertes, Conseil, écran de victoire).
- **Le Conseil** : appel, révélation, vote ou éjection, avec audio synchronisé.
- **Rôles spéciaux** : Imposteur, Shérif, Amoureux, Maire, Ingénieur, Médecin, Tapageur…
- **Sabotages** : alerte plein écran sur tous les téléphones + brouillage des caméras.
- **Salle de Sécurité** : jusqu'à 4 flux caméra (RTSP ou webcam USB) en WebRTC basse latence via MediaMTX.
- **Conditions de victoire automatiques** et reconnexion transparente des joueurs.

## 🏗️ Architecture

```
 Téléphones joueurs     Panneau Admin     Projecteur     Salle de Sécurité
        │                     │                │                 │
        └──── HTTP + Socket.io (temps réel) ───┘                 │ WebRTC
                              │                                  │
                  ┌───────────▼───────────┐          ┌───────────▼─────────┐
                  │  Node.js / Express    │          │      MediaMTX       │
                  │  routes · controllers │          │  (FFmpeg: RTSP/USB  │
                  │  services · sockets   │          │   → WebRTC)         │
                  └───────────┬───────────┘          └───────────▲─────────┘
                              │                                  │
                        ┌─────▼─────┐                  Caméras IP RTSP / webcam
                        │   MySQL   │
                        └───────────┘
```

Détail fichier par fichier : [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## 🧰 Stack

Node.js · Express · Socket.io · MySQL (`mysql2`) · express-session · MediaMTX + FFmpeg · HTML/CSS/JS vanilla (pas de framework front) · Docker Compose.

## 🚀 Lancement rapide (Docker)

Prérequis : [Git](https://git-scm.com/downloads) et [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Ubuntu : voir [`docs/GUIDE-IRL.md`](./docs/GUIDE-IRL.md#0-installation-de-zéro-sur-ubuntu)).

```bash
git clone https://github.com/NonoIG2I/among-us-irl.git && cd among-us-irl
cp .env.example .env && cp mediamtx.example.yml mediamtx.yml
nano .env                               # renseigner SERVER_IP, DB_PASS, DB_ROOT_PASS, SESSION_SECRET
docker compose up --build
```

> Soirée hors-ligne (routeur sans Internet) : précharge les images avant, voir [`docs/GUIDE-IRL.md`](./docs/GUIDE-IRL.md#0-installation-de-zéro-sur-ubuntu) (Phase A / Phase B).

- `mediamtx.yml` n'est à éditer que pour utiliser des caméras (URL RTSP).
- `DB_PASS`, `DB_ROOT_PASS` et `SESSION_SECRET` sont des mots de passe libres : choisis-les toi-même.
- Application : `http://<SERVER_IP>:3000` — QR code d'accès : `/acces`
- MySQL est initialisé automatiquement depuis `amongus.sql` au premier démarrage (`docker compose down -v` pour le réinitialiser).
- Comptes de démo : `Admin` / `admin1234` et `Joueur1..4` / `demo1234` — **à changer avant toute utilisation réelle**.
- Webcam USB (Linux) : `docker compose -f docker-compose.yml -f docker-compose.usb.yml up --build`.
- Sans caméras : `docker compose up --build app db`.

> `SERVER_IP` doit être l'IP de la machine sur le réseau local : dans Docker, l'auto-détection ne voit que l'IP du conteneur.

## 🔧 Lancement manuel

Prérequis : Node.js 18+, MySQL 8 / MariaDB, (optionnel) MediaMTX avec FFmpeg.

```bash
npm install
cp .env.example .env                    # DB_HOST=localhost, identifiants MySQL
mysql -u <user> -p -e "CREATE DATABASE amongus CHARACTER SET utf8mb4"
mysql -u <user> -p amongus < amongus.sql
npm start                               # ou npm run dev
```

Si `SERVER_IP` est vide, l'IP locale est détectée automatiquement (interfaces Docker/VPN ignorées).
Caméras (optionnel) : `cp mediamtx.example.yml mediamtx.yml`, puis `./mediamtx mediamtx.yml`.

## 📱 Pages

| URL | Usage |
|-----|-------|
| `/` | Connexion (redirige selon le compte) |
| `/acces` | QR code d'accès à afficher aux joueurs |
| `/joueur` | Interface joueur |
| `/admin` | Panneau animateur |
| `/projecteur` | Grand écran (Admin) |
| `/securite` | Salle de Sécurité (caméras) |

## 📖 Documentation

- [Guide animateur IRL](./docs/GUIDE-IRL.md) : caméras, QR code, IP fixe, checklist, dépannage
- [Architecture détaillée](./ARCHITECTURE.md)

## ⚠️ Remarques

Projet conçu pour un **réseau local de confiance** : les mots de passe de démo sont en clair en base et le trafic est en HTTP. Ne pas exposer sur Internet en l'état.
