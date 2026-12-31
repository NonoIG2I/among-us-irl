# 🎬 Guide animateur — Soirée Among Us IRL

## 0. Installation de zéro sur Ubuntu

Deux phases, à suivre dans l'ordre.

### Phase A — Préparation AVEC Internet (box maison ou partage 4G)

**1. Installer Git et Docker**

```bash
sudo apt update && sudo apt install -y git
curl -fsSL https://get.docker.com | sudo sh      # script officiel : Docker Engine + plugin Compose
sudo usermod -aG docker $USER
```

Puis **déconnecte-toi et reconnecte-toi** (ou redémarre) pour activer le groupe `docker`.

**2. Cloner le projet et copier les fichiers d'exemple**

```bash
git clone https://github.com/NonoIG2I/among-us-irl.git && cd among-us-irl
cp .env.example .env && cp mediamtx.example.yml mediamtx.yml
```

**3. Précharger TOUTES les images (phpMyAdmin inclus) et builder l'app**

```bash
docker compose --profile "*" pull && docker compose build
```

> Sans `--profile "*"`, l'image `phpmyadmin` (profil `tools`) n'est pas téléchargée et son lancement échouera hors-ligne.

**4. Ouvrir les ports (si `ufw` est actif)**

```bash
sudo ufw allow 3000/tcp && sudo ufw allow 8889/tcp && sudo ufw allow 8189/udp
```

### Phase B — Configuration et lancement sur le réseau de la soirée (HORS-LIGNE)

**1. Relever l'IP du PC sur le réseau de la soirée**

Connecte le PC au routeur/Wi-Fi de la soirée, puis :

```bash
ip -4 -br addr
```

Prends l'IP de l'interface Wi-Fi ou Ethernet (`wlp…` / `enp…`), **pas** une IP VPN/Tailscale (`tailscale0`, `100.x`).

**2. Éditer `.env`**

`nano .env` (enregistrer : `Ctrl+O`, `Entrée`, quitter : `Ctrl+X`), puis renseigne :
- `SERVER_IP=<ton IP>` (**sans `#` devant**) ;
- `DB_PASS`, `DB_ROOT_PASS` et `SESSION_SECRET` : des mots de passe libres, à choisir toi-même.

`mediamtx.yml` n'est à éditer que si tu utilises des caméras (voir [section 3](#3-caméras)).

**3. Lancer le jeu**

```bash
docker compose up -d app db     # sans caméras
docker compose up -d            # avec caméras (ajoute MediaMTX)
```

Ouvre ensuite `http://<SERVER_IP>:3000`.

**4. Rappels utiles**

- Après toute modification de `.env` : `docker compose down && docker compose up -d` (ou `up -d app db` sans caméras).
- `docker compose down` **conserve** la BDD ; `docker compose down -v` la **réinitialise** (réimporte `amongus.sql`). Nécessaire si tu changes `DB_PASS` / `DB_ROOT_PASS` après un premier démarrage.
- phpMyAdmin (optionnel, accessible seulement depuis le PC serveur) :

```bash
docker compose --profile tools up -d phpmyadmin     # http://127.0.0.1:8080
```

## 1. Réseau et IP fixe

Tous les appareils (PC serveur, téléphones, caméras) doivent être sur le **même WiFi/réseau**.

1. IP du PC sur macOS : `ipconfig getifaddr en0` ; sur Windows : `ipconfig` (sur Ubuntu, voir la phase B ci-dessus).
2. Pour qu'elle ne change pas : dans l'interface de ta box/routeur, crée un **bail DHCP statique** (lie la MAC du PC à une IP, ex. `192.168.1.10`). Fais pareil pour chaque caméra IP.
3. `SERVER_IP` (dans `.env`) doit toujours correspondre à cette IP, ou utilise `PUBLIC_URL=http://...` à la place.
   - Vide = détection automatique au démarrage hors Docker (l'IP peut changer d'une soirée à l'autre).
   - **Obligatoire avec Docker.**

Optionnel (Linux) : `sudo bash scripts/setup-amongus-local.sh` configure `http://amongus.local` via Avahi (mDNS). Ne fonctionne pas sur tous les téléphones Android.

## 2. QR code d'accès

Une fois le serveur lancé, ouvre `http://<SERVER_IP>:3000/acces` sur l'écran/projecteur : les joueurs scannent le QR code pour atteindre la page de connexion. Au démarrage, le terminal affiche aussi l'URL de connexion et celle du QR code.

## 3. Caméras

Toute la config est dans `mediamtx.yml` (copie de `mediamtx.example.yml`, **jamais commité**).

### Caméra IP (RTSP)
1. Récupère l'URL RTSP dans l'app/interface de la caméra (ex. `rtsp://USER:PASSWORD@IP:554/h264_stream`, le chemin varie selon la marque).
2. Teste-la avec VLC (*Média → Ouvrir un flux réseau*).
3. Renseigne-la dans un bloc `cam1` … `cam3` de `mediamtx.yml`.

### Webcam USB (cam4, Linux)
1. Identifie le périphérique : `ls /dev/video*` ou `v4l2-ctl --list-devices`.
2. Décommente `cam4` dans `mediamtx.yml` et adapte `/dev/videoX`. Si pas d'image : `-input_format yuyv422` ou `-video_size 640x480`.
3. Docker : `USB_CAMERA_DEVICE=/dev/videoX` dans `.env`, puis `docker compose -f docker-compose.yml -f docker-compose.usb.yml up`.
4. Sans Docker : `sudo docker run --rm -it --network=host --device=/dev/videoX -v $PWD/mediamtx.yml:/mediamtx.yml bluenviron/mediamtx:latest-ffmpeg`.
5. Ferme toute autre appli qui utilise la webcam (OBS, visio…).

> Utiliser l'image `latest-ffmpeg` (pas `latest`), sinon `stream not found`.
> Les webcams USB ne sont pas accessibles depuis Docker Desktop (macOS/Windows) : lance alors MediaMTX en natif.

### Vérifier
Ouvre `http://<SERVER_IP>:8889/cam1/` (… `cam4`), puis `/securite` connecté en Admin et clique **Allumer** sur chaque caméra.

## 4. Checklist de soirée

**Avant (J-1)**
- [ ] IP fixe PC + caméras configurée, `SERVER_IP` à jour
- [ ] `docker compose up` (ou `npm start`) lance sans erreur
- [ ] Comptes joueurs créés dans `/admin → Gestion des Joueurs` (mots de passe de démo changés)
- [ ] Missions et rôles choisis ; caméras testées sur `:8889/camX/`

**Jour J**
- [ ] PC branché secteur, veille désactivée, tout sur le même WiFi
- [ ] Serveur démarré, `/acces` affiché (QR code)
- [ ] `/projecteur` ouvert sur le grand écran, `/securite` sur le poste caméras
- [ ] Partie créée dans « Lancer Partie » ; tous les joueurs connectés dans le Lobby
- [ ] Cliquer **LANCER**

**Après**
- [ ] Consulter le journal `/admin/journal`, arrêter les services (`docker compose down`)

## 5. Dépannage

| Problème | Piste |
|----------|-------|
| Les téléphones n'atteignent pas le site | Même WiFi ? Isolation des clients (AP isolation) désactivée ? Pare-feu `3000` ouvert ? |
| QR code avec une mauvaise IP | Fixer `SERVER_IP` / `PUBLIC_URL` ; avec Docker, elle est obligatoire |
| Port 3000 déjà utilisé | `npx kill-port 3000` ou changer `PORT` dans `.env` |
| Erreur MySQL au démarrage | Vérifier `DB_*` dans `.env` ; Docker : `docker compose logs db` |
| BDD à réinitialiser | `docker compose down -v` puis `up` (réimporte `amongus.sql`) |
| Caméra « stream not found » | Image `latest-ffmpeg` ? URL RTSP valide (test VLC) ? IP caméra changée ? |
| Caméra noire en WebRTC | Ports `8889/tcp` + `8189/udp` ouverts ; `SERVER_IP` correct (Docker) |
| Webcam USB muette | Mauvais `/dev/videoX`, autre appli qui l'utilise, essayer `yuyv422` |
| Joueur déconnecté en cours de partie | Il se reconnecte avec le même compte : l'état est restauré |
