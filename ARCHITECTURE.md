# Architecture — Among Us IRL

Cartographie du projet pour localiser rapidement chaque responsabilité.

## Vue d'ensemble

```
Navigateur (Joueur / Admin / Projecteur)
        │  HTTP (pages, API REST)          WebSocket (Socket.io)
        ▼                                  ▼
┌───────────────────────────────────────────────────────────┐
│  server.js  →  express.js  →  routes  →  controllers      │
│              ↘  session.js                                 │
│              ↘  sockets/index.js  →  *.handler.js         │
│              ↘  database.js  →  MySQL (amongus.sql)     │
└───────────────────────────────────────────────────────────┘
```

| Rôle utilisateur | URL | Page | JS client | Handler Socket | Room Socket.io |
|------------------|-----|------|-----------|----------------|-----------------|
| Connexion | `/` | `views/index.html` | `login.js` | — | — |
| Joueur (smartphone) | `/joueur` | `views/player/index.html` | `player.js` | `player.handler.js` | `player:<id_joueur>` |
| Admin (animateur) | `/admin` | `views/admin/index.html` | `admin.js` | `admin.handler.js` | `room:admin` |
| Projecteur (écran) | `/projecteur` | `views/projector/index.html` | `projector.js` | `projector.handler.js` | `room:projector` |
| Salle de Sécurité (poste fixe, caméras WebRTC) | `/securite` | `views/security/index.html` | `security.js` | — (purement passif, aucun handler dédié) | — |

Les rooms Socket.io permettent de cibler précisément un destinataire (ex. l'écran
rouge de la victime d'un Kill) sans jamais diffuser l'information en `io.emit`
global, qui la révélerait à tout le monde (Projecteur compris).

---

## Racine

| Fichier | Rôle |
|---------|------|
| `server.js` | Point d'entrée : charge `.env`, init MySQL, crée Express + HTTP server, init Socket.io, écoute le port. |
| `package.json` | Dépendances (`express`, `socket.io`, `mysql2`, `express-session`, `dotenv`, `multer`) et scripts `start` / `dev`. |
| `package-lock.json` | Verrouillage des versions npm. |
| `.env` / `.env.example` | Config locale : `PORT`, `DB_*`, `SESSION_SECRET`. |
| `.cursorrules` | Règles absolues du projet pour l'IA. |
| `.gitignore` | Exclut `node_modules/`, `.env`, logs. |
| `amongus.sql` | Schéma + données MySQL complet (dump phpMyAdmin), à jour avec toutes les colonnes (installation neuve). |
| `migrations/` | Scripts SQL incrémentaux à appliquer sur une base déjà existante (cf. section Base de données). |
| `mediamtx.yml` | Configuration du serveur [MediaMTX](https://github.com/bluenviron/mediamtx) : déclare un `path` WebRTC (`cam1`…`cam4`) par caméra, chacun retransmettant un flux RTSP source (cf. `RTSP_CAMERA_*` dans `.env`). C'est ce serveur (lancé à part, hors Node.js) qui expose les flux consommés en iframe par `views/security` sur le port `8889`. |
| `README.md` | Guide d'installation et démarrage rapide. |
| `ARCHITECTURE.md` | Ce fichier — cartographie du projet. |

---

## `src/` — Logique serveur

### `src/config/`

| Fichier | Rôle |
|---------|------|
| `database.js` | Connexion MySQL (`createConnection`), export `initDatabase()`, `getDb()`, `closeDatabase()`. |
| `express.js` | Factory `createApp()` : JSON/urlencoded, session, static `public/`, routes, gestionnaire d'erreurs global. |
| `session.js` | Middleware `express-session` (8h, cookie `httpOnly`, `saveUninitialized: false`). |

### `src/utils/`

| Fichier | Rôle |
|---------|------|
| `db.util.js` | Enrobe `db.query` (callback, style `mysql2`) dans une Promise (`query(db, sql, params)`) pour écrire les contrôleurs/services en `async/await`. Utilisé par tous les contrôleurs et services. |

### `src/services/`

Logique métier partagée entre plusieurs contrôleurs (extraite pour éviter la duplication entre le flux "Kill Imposteur" et le flux "Éjection Conseil").

| Fichier | Rôle |
|---------|------|
| `victoire.service.js` | **Source de vérité unique** des conditions de victoire. `verifierEtDeclarerVictoire(idJeu)` — appelée à exactement 3 moments (cf. Flux clés) : ne fait rien si la partie n'est plus `en_cours` (anti double-déclaration en cas d'appels concurrents) ; vérifie **Victoire Crewmates** (Barre Globale à 100 %, OU plus aucun Imposteur en vie) puis **Victoire Imposteurs** (Imposteurs vivants ≥ Autres vivants) ; si une condition est remplie, appelle `declarerVictoire` : `jeu.statut = 'termine'`, `jeu.resultat` renseigné, `jeu.en_conseil = 0`, émet `game:ended` (avec la liste `victors` des avatars gagnants) à **tout le monde**. `declarerVictoireManuelle(idJeu, resultat)` — force une victoire sans passer par les conditions automatiques (bouton Admin "Victoire Imposteurs (Sabotage non réparé)"). |
| `medecin.service.js` | Vue "Monitoring" du rôle Médecin. `construireVueMedecin(idJeu)` — liste tous les joueurs avec leur état **RÉEL** (`participation_jeu.etat`, jamais `etat_affiche`). `notifierMedecins(idJeu)` — envoie `medecin:etat-joueurs` à chaque joueur ayant `role = 'medecin'` (room `player:<id>`), appelée après CHAQUE changement d'état réel (Kill Imposteur, élimination Admin, Éjection Conseil). Les autres joueurs et le Projecteur ne reçoivent jamais cet événement. |
| `roles.service.js` | **Effets de rôle partagés** entre tous les flux d'élimination. `distribuerRolesAvecPaires` / `lierPairesAmoureux` / `synchroniserPairesAmoureux` — attribution des rôles spéciaux (le couple `amoureux` occupe 2 slots et lie `participation_jeu.id_partenaire_amoureux`). `appliquerMort(idJeu, idJoueur, options)` — source unique pour passer un joueur à `mort` : journalise dans `historique_jeu`, déclenche la cascade **Amoureux** (si l'un meurt, l'autre meurt), émet `tapageur:mort` **globalement** si le mort était Tapageur. `notifierMortsApresElimination` — notifie Admin + victime(s) + Médecins. `capacitesRoleDisponibles` — bloque les actions actives si mort, Conseil, ou Sabotage (sauf **Ingénieur**, qui peut agir pendant un Sabotage / brouillage caméras). |
| `historique.service.js` | Journal `historique_jeu` (préparation **Docteur**). `enregistrerAction` — insert audit ; `listerHistoriqueMorts` — liste les entrées `mort:*` (non exposée au joueur tant que le Docteur n'est pas finalisé). |

### `src/routes/`

| Fichier | Rôle |
|---------|------|
| `index.js` | Routeur principal : monte `/api` puis `/`. |
| `api.routes.js` | REST : `GET /health`, `POST /login`, `POST /logout`, `GET /me`, `GET /jeu/etat-public` (**seule route sans authentification** — `{ en_conseil, phase_conseil, sabotage_actif, brouillage_cameras }` uniquement, consommée par `login.js` **et** `security.js` ; anciennement `GET /conseil/etat-public`, renommée pour couvrir aussi le Sabotage puis le brouillage des caméras), CRUD `/joueurs`, CRUD `/missions` ; **Lancement de partie** : `GET /roles`, `GET /parties/en-attente`, `POST /parties`, `PUT /parties/:id/roles`, `DELETE /parties/:id` ; **Tableau de bord Live** (réservé admin) : `PUT /jeu/:id/lancer`, `PUT /jeu/:id/terminer`, `GET /jeu/en-cours` (vue **réelle**, réservée à l'Admin), `GET /jeu/:id_jeu/joueur/:id_joueur/missions`, `PUT /jeu/:id_jeu/joueur/:id_joueur/defi/:id_defi/valider`, `PUT /jeu/:id_jeu/joueur/:id_joueur/eliminer` (élimination manuelle **hors Conseil**) ; **Conseil (Phases 1 & 2 & 3) + Fin de Partie manuelle** (réservé admin) : `PUT /jeu/:id/conseil/appeler` (Phase 1 — appel déclenché par l'Admin, équivalent du bouton téléphone), `PUT /jeu/:id/conseil/audio-off` (Phase 2 — révélation), `PUT /jeu/:id_jeu/joueur/:id_joueur/ejecter` (Phase 3 — éjection par vote), `PUT /jeu/:id/conseil/terminer` (bouton "Fin de Conseil", déclencheur n°3 de victoire), `PUT /jeu/:id/victoire-manuelle/imposteurs` ; **Sabotage** (réservé admin) : `PUT /jeu/:id/sabotage/toggle` (bascule `sabotage_actif`, bouton "Sabotage"/"Résoudre le Sabotage" de la barre d'actions globales) ; **Salle de Sécurité** (réservé admin) : `PUT /jeu/:id/cameras/toggle` (bascule `brouillage_cameras`, bouton "Brouiller les Caméras"/"Réparer les Caméras" de la barre d'actions globales, indépendant du Sabotage classique) ; **Projecteur** : `GET /projector/etat-actuel` (vue **publique**, `etat_affiche`, distincte de `/jeu/en-cours`) ; **Interface Joueur** (session du joueur, `requireApiAuth`) : `GET /player/state`, `PUT /player/mission/:id/submit`, `PUT /player/kill/:id_cible`, `PUT /player/sherif/kill/:id_cible` (Shérif — tir unique), `PUT /player/sabotage` (déclenchement par un Imposteur), `PUT /player/sabotage/resoudre` (Ingénieur — résout le Sabotage actif), `PUT /player/cameras/jam` (déclenchement du brouillage des caméras par un Imposteur, bouton "📡 Brouiller les Caméras" de `#modal-outils-imposteur`), `PUT /player/cameras/reparer` (Ingénieur — répare les caméras), `PUT /player/conseil` (Phase 1 — appel), `PUT /player/vote` (Mode Vote — scrutin joueur). |
| `pages.routes.js` | Pages HTML avec `noCache` : `/`, `/joueur`, `/admin`, `/projecteur`, `/securite` + guards auth (`/projecteur` et `/securite` réservées admin — ouvertes depuis un poste fixe dédié, jamais sur le téléphone d'un joueur). |

### `src/controllers/`

| Fichier | Rôle |
|---------|------|
| `pages.controller.js` | Sert les fichiers HTML depuis `views/` via `sendFile`, dont `securite` (`views/security/index.html`). |
| `auth.controller.js` | Login (vérif `joueurs` en BDD → `req.session.joueur`), logout (`session.destroy`), `me` (état session). |
| `api.controller.js` | `healthCheck` : ping MySQL (`SELECT 1`). |
| `admin.controller.js` | CRUD table `joueurs` (onglet "Gestion des Joueurs"). |
| `mission.controller.js` | CRUD table `defis` (onglet "Gestion des Missions"), gestion des images. |
| `jeu.controller.js` | Onglet "Lancer Partie" (Configuration + Lobby + Tableau de bord Live) **et** toute la logique Conseil/Sabotage/Fin de Partie côté Admin. Fonctions clés : `createPartie`/`updateRolesPartie`/`deletePartie`/`lancerPartie` (algorithmes de distribution rôles/missions, inchangés) ; `construireDashboard` — reconstruit l'état complet d'une partie `en_cours` (participants avec `etat` **et** `etat_affiche`, `en_conseil`, `phase_conseil`, `sabotage_actif`, `resultat`) : c'est la vue **réelle**, réservée à l'Admin (`getPartieEnCours`) ; `construireVueProjecteur` — même requête que `construireDashboard` mais remplace `etat` par `etat_affiche` dans le résultat final (`sabotage_actif` est repris tel quel, non sensible) : c'est la vue **publique**, servie par `getVueProjecteurActuelle` (`GET /api/projector/etat-actuel`) — le Projecteur n'appelle JAMAIS `construireDashboard`/`getPartieEnCours` ; `eliminerJoueur` — élimination manuelle **hors Conseil** (bloquée si `en_conseil = 1`, message "Utilise Éjecter pendant un Conseil") : met à jour `etat` uniquement (`etat_affiche` intact), notifie `room:admin` + la victime (`player:<id>`) + les Médecins (`notifierMedecins`), **jamais le Projecteur** ; `appelerConseilAdmin` — équivalent Admin du bouton téléphone "📢 Appeler le Conseil" (bouton "Appeler un Conseil" du Tableau de bord Live) : mêmes effets que `player.controller.js#appelerConseil`, mais sans vérification de rôle/état puisque l'Admin n'est jamais un participant (`participation_jeu`) ; `declencherAudioOffConseil` — Conseil Phase 2 : synchronise `etat_affiche = etat` pour TOUS les participants (révèle en une fois toutes les morts du round), passe `phase_conseil = 'revele'`, émet `council:audio_stopped` avec la vue Projecteur à jour ; `ejecterJoueur` — Conseil Phase 3 : met à jour `etat` **et** `etat_affiche` (la grille est déjà révélée, l'animation plein écran masque la transition), émet `council:ejection` **globalement** (seul cas où le Projecteur reçoit un changement d'état en direct), notifie les Médecins, **volontairement aucun check de victoire** (laisse l'animation se terminer) ; `terminerConseil` — bouton "Fin de Conseil" : sort du mode Conseil puis appelle `verifierEtDeclarerVictoire` (déclencheur n°3) — si victoire, `game:ended` a déjà été émis (pas de `council:ended`, pour éviter tout conflit d'animation) ; `basculerSabotage` — bouton Admin "Sabotage"/"Résoudre le Sabotage" de la barre d'actions globales (`PUT /jeu/:id/sabotage/toggle`) : bascule simplement `jeu.sabotage_actif` (0 ↔ 1) et émet `sabotage:started`/`sabotage:ended` **globalement** selon le nouvel état — même paire d'événements que celle émise par `player.controller.js#sabotage` (déclenchement Imposteur) pour l'activation, seule la résolution passant obligatoirement par ce bouton Admin ; `basculerBrouillageCameras` — bouton Admin "📡 Brouiller les Caméras"/"🛠️ Réparer les Caméras" de la barre d'actions globales (`PUT /jeu/:id/cameras/toggle`) : bascule `jeu.brouillage_cameras` (0 ↔ 1, colonne **indépendante** de `sabotage_actif`) et émet `camera:jammed`/`camera:fixed` **globalement** — seule `views/security` (Salle de Sécurité) réagit réellement à ces événements ; même paire d'événements que celle émise par `player.controller.js#brouillerCameras` (déclenchement Imposteur) pour l'activation, seule la résolution passant obligatoirement par ce bouton Admin ; `victoireManuelleImposteurs` — bouton Admin "Victoire Imposteurs (Sabotage non réparé)" ; `getEtatJeuPublic` — `GET /api/jeu/etat-public`, **sans authentification** : renvoie uniquement `{ en_conseil, phase_conseil, sabotage_actif, brouillage_cameras }` (aucune donnée sensible), consommé par `login.js` pour afficher l'écran Conseil et/ou l'écran Sabotage sur la page de connexion elle-même, et par `security.js` pour restaurer l'écran Conseil et/ou l'effet de brouillage lors d'une reconnexion de la Salle de Sécurité (anciennement `getEtatConseilPublic` / `GET /api/conseil/etat-public`) ; `terminerPartie` — terminaison manuelle sans condition de victoire (`resultat = null`). |
| `player.controller.js` | Interface Joueur (téléphone) — **Le Caméléon**, Kill Imposteur, Sabotage, Conseil Phase 1, Médecin. `getState` — renvoie rôle/état/missions (assainies), `allies`/`cibles` si Imposteur, `joueurs` (vue Médecin via `construireVueMedecin`) si `role === 'medecin'`, et `jeu.en_conseil`/`jeu.phase_conseil`/`jeu.sabotage_actif` (permet au téléphone de retomber sur l'écran Conseil ou l'écran Sabotage après une reconnexion, sans jamais revenir aux missions). `submitMission` — bypass furtif inchangé, puis appelle `verifierEtDeclarerVictoire` (**déclencheur n°1**, Barre Globale à 100 %). `kill` — réservé à un Imposteur en vie, **bloqué pendant un Conseil** (mais PAS pendant un Sabotage — c'est justement le moment où l'Imposteur est censé en profiter, cf. le bouton "Diagnostic / Outils" de l'écran Caméléon) : met à jour `etat` uniquement (`etat_affiche` intact, le Projecteur ne révèle rien avant le prochain Conseil), notifie la victime (`player:killed`, room `player:<id>` → écran rouge), `room:admin` (`player:eliminated`), les Médecins (`notifierMedecins`) — **jamais le Projecteur ni les autres joueurs** — puis appelle `verifierEtDeclarerVictoire` (**déclencheur n°2**, Imposteurs ≥ Autres). `sabotage` — réservé à un Imposteur en vie, **bloqué pendant un Conseil**, refusé si un Sabotage est déjà actif : passe `jeu.sabotage_actif = 1` et émet `sabotage:started` **globalement** (même événement que le bouton Admin `basculerSabotage` lors de l'activation) — chaque téléphone bascule sur l'écran Caméléon rouge plein écran, le Projecteur affiche sa grosse alerte, `login.js` masque le formulaire pour toute borne fixe déconnectée entre-temps. `brouillerCameras` — `PUT /api/player/cameras/jam`, réservé à un Imposteur en vie, **bloqué pendant un Conseil**, refusé si les caméras sont déjà brouillées (bouton "📡 Brouiller les Caméras" de `#modal-outils-imposteur`) : passe `jeu.brouillage_cameras = 1` (colonne **indépendante** de `sabotage_actif` — les deux mécaniques peuvent coexister) et émet `camera:jammed` **globalement** ; contrairement au Sabotage, cet événement ne change RIEN sur le téléphone ni le Projecteur — seule `views/security` y réagit (effet "neige TV" plein écran par-dessus la grille de caméras). `appelerConseil` — Conseil **Phase 1** : `jeu.en_conseil = 1`, `jeu.phase_conseil = 'appel'`, émet `council:called` à tout le monde (téléphones + Projecteur basculent sur l'écran "Conseil en cours" avec audio en boucle). |

### `src/middlewares/`

| Fichier | Rôle |
|---------|------|
| `noCache.middleware.js` | Headers anti-cache sur les pages HTML (bloque retour arrière navigateur). |
| `auth.middleware.js` | `redirectIfAuthenticated`, `requirePlayer`, `requireAdmin`, `requireApiAuth`, `requireApiAdmin`. |
| `upload.middleware.js` | Config `multer` pour `uploadAvatar` et `uploadMission`. |

### `src/sockets/`

| Fichier | Rôle |
|---------|------|
| `index.js` | Init Socket.io sur le serveur HTTP, enregistre les 3 handlers, export `getIO()`. |
| `player.handler.js` | `player:join` fait rejoindre la room `player:<id_joueur>` — permet aux contrôleurs de cibler précisément CE joueur (écran rouge Kill, modale Médecin) sans `io.emit` global. `player:disconnect` (log). Tous les événements de jeu (`mission:updated`, `player:killed`, `player:eliminated`, `sabotage:started`/`sabotage:ended`, `council:*`, `medecin:etat-joueurs`) sont émis **directement** par les contrôleurs via `getIO()`. |
| `admin.handler.js` | `admin:join` fait rejoindre la room `room:admin` (nécessaire pour recevoir `player:eliminated` ciblé). `admin:start-game` — relaie `game:started` à tout le monde une fois `jeu.statut = 'en_cours'` en BDD. |
| `projector.handler.js` | `projector:join` fait rejoindre la room `room:projector`. Le Projecteur est purement passif : il écoute `game:started`/`game:ended`/`mission:updated`/`mission:validated:admin`/`sabotage:started`/`sabotage:ended`/`council:*`, mais **ne reçoit jamais** `player:eliminated` (Kill Imposteur ou élimination Admin hors Conseil) — les morts restent affichées "en vie" jusqu'au prochain Conseil. |

---

## `views/` — Pages HTML (no-cache)

| Fichier | Rôle |
|---------|------|
| `index.html` | Page de connexion (formulaire nom/mdp, erreurs, lien vers `login.css`). Inclut aussi `#login-council-screen` (masque le formulaire si un Conseil est en cours ailleurs — borne fixe déconnectée en fin de Conseil, ou avant identification) et `#login-sabotage-screen` (même principe, écran rouge clignotant "SABOTAGE EN COURS" si un Sabotage est en cours ailleurs), chacun avec son propre lien discret "Administration ?" pour ne jamais bloquer l'accès Admin (le Conseil reste visuellement prioritaire si les deux écrans devaient survenir en même temps). |
| `player/index.html` | Interface joueur mobile — **Le Caméléon**, avec 5 écrans plein écran mutuellement exclusifs (contrôlés par `player.js`, jamais de rechargement de page) : `#player-error-screen` (pas de partie en cours) ; `#player-council-screen` (Conseil Phases 1/2 — remplace TOUT l'écran de jeu, icône + audio `council.mp3` en boucle ; un joueur qui se reconnecte pendant un Conseil y retombe automatiquement, sans jamais accéder aux missions) ; `#player-sabotage-screen` (Sabotage — remplace TOUT l'écran de jeu par une alerte rouge clignotante, icône + audio `sabotage.mp3` en boucle, masque les missions ; contient le bouton `#btn-diagnostic` "🛠️ Diagnostic / Outils", strictement identique en apparence pour tous les rôles — c'est le Caméléon de cet écran, cf. `player.js`) ; `#player-victory-screen` (écran de victoire — image, titre, avatars des gagnants, audio) ; `#player-killed-flash` (flash rouge plein écran ~2s, uniquement à la réception de `player:killed`/`player:eliminated` pour LA victime) ; `#player-game-screen` (écran de jeu normal, identique pour tous les rôles). Trois modales "Outils" mutuellement exclusives, décidées uniquement par `player.js` selon le rôle : `#modal-outils-generic` (Crewmate, ou rôle secret mort/hors service), `#modal-outils-imposteur` (KILL + Sabotage + `#btn-cameras` "📡 Brouiller les Caméras" (Salle de Sécurité, indépendant du Sabotage classique) — peut aussi s'ouvrir PAR-DESSUS `#player-sabotage-screen` via le bouton "Diagnostic / Outils"), `#modal-outils-medecin` (liste de TOUS les joueurs avec leur état réel, mise à jour en direct via `medecin:etat-joueurs` — c'est la fonctionnalité "Monitoring" du Médecin, sa vue de jeu principale restant strictement identique au Caméléon). |
| `admin/index.html` | Panneau admin : onglets Joueurs / Missions / Lancer Partie. Le Tableau de bord Live ajoute : barre d'actions globales avec les boutons "💣 Sabotage"/"🛠️ Résoudre le Sabotage" (`#dashboard-sabotage`, bascule selon `sabotage_actif`), "📡 Brouiller les Caméras"/"🛠️ Réparer les Caméras" (`#dashboard-cameras`, bascule selon `brouillage_cameras`, indépendant du Sabotage) et "📢 Appeler un Conseil" (`#dashboard-conseil`, désactivé pendant un Conseil déjà en cours), "🔪 Victoire Imposteurs (Sabotage non réparé)", "Terminer la partie", liens "Ouvrir le Projecteur" et "Ouvrir la Sécurité" ; **barre Conseil** (`#dashboard-council-bar`, visible uniquement pendant un Conseil) avec l'indicateur de phase et les boutons "🔇 Éteindre l'audio (Voir les morts)" (Phase 1 uniquement) et "✅ Fin de Conseil" ; grille de supervision (état **réel**, jamais `etat_affiche` — l'Admin voit toujours tout). Le panneau de détail joueur affiche un bouton "💀 Éliminer ce joueur" **hors Conseil** ou "🚀 Éjecter ce joueur" **pendant un Conseil** (même bouton, deux endpoints différents selon `jeu.en_conseil`). |
| `projector/index.html` | Affichage grand écran, protégé par `requireAdmin`. Écrans plein écran mutuellement exclusifs : `#projector-waiting` (attente/fin de partie), `#projector-content` (grille normale, `etat_affiche` uniquement — jamais un mort en direct), `#projector-sabotage-screen` (Sabotage — grosse alerte rouge clignotante "SABOTAGE EN COURS" qui remplace TOUT `#projector-content` — barre de progression globale et grille comprises — audio `sabotage.mp3` en boucle), `#projector-council-screen` (Conseil Phase 1, "Conseil en cours" + audio en boucle, prioritaire sur l'écran Sabotage si les deux sont actifs), `#projector-eject-screen` (Conseil Phase 3 — animation plein écran : fond noir, étoiles CSS, photo qui traverse l'écran avec le nom, audio `eject.mp3`, ~5s), `#projector-victory-screen` (écran de victoire, identique en principe aux téléphones). Le bandeau `#projector-banner` (`.projector-banner--sabotage`/`--meeting`) n'est plus utilisé pour le Sabotage (remplacé par l'écran plein écran dédié), conservé pour d'éventuelles alertes futures plus discrètes. Le Projecteur ne réagit PAS au brouillage des caméras (`camera:jammed`/`camera:fixed`) — seule `views/security` y est sensible. |
| `security/index.html` | Salle de Sécurité — poste fixe dédié protégé par `requireAdmin`, **rôle purement passif** (comme le Projecteur, aucun handler Socket dédié). Grille de caméras (`#security-camera-grid`, construite dynamiquement par `security.js` à partir de `cam1`…`cam4`) : chaque carte affiche un flux WebRTC servi par MediaMTX dans une `<iframe>` (masquée par défaut, remplacée par un placeholder "Caméra éteinte" tant que le bouton "Allumer" n'a pas été cliqué) + un bouton plein écran. Deux écrans plein écran mutuellement exclusifs, PAR-DESSUS la grille : `#security-council-screen` (Conseil Phase 1/2 — masque toute la grille, strictement identique en apparence à `#player-council-screen`/`#projector-council-screen`, réutilise les mêmes classes CSS partagées de `main.css`) et `#security-victory-screen` (écran de fin de partie, identique en principe aux téléphones/Projecteur). `#security-jam-overlay` (brouillage des caméras, `camera:jammed`) se superpose À LA GRILLE UNIQUEMENT (sous le Conseil et la Victoire en z-index) : effet "neige TV" en pur CSS (bruit SVG `feTurbulence` animé + scanlines) et texte rouge clignotant "SIGNAL PERDU — SABOTAGE EN COURS", retiré à la réception de `camera:fixed`. |

---

## `public/` — Assets statiques (cache autorisé)

### `public/css/`

| Fichier | Rôle |
|---------|------|
| `login.css` | Styles dédiés à la page de connexion, dont `.login-council-screen` (écran Conseil plein écran, identique en principe à `.player-council-screen`/`.projector-council-screen` mais dupliqué ici pour ne charger que `login.css` sur cette page) et `.login-sabotage-screen` (même principe pour le Sabotage : fond rouge clignotant `@keyframes login-sabotage-pulse-bg`, icône clignotante `login-sabotage-icon-blink` ; `z-index` volontairement inférieur à `.login-council-screen` pour que le Conseil reste prioritaire si les deux écrans devaient se superposer). |
| `main.css` | Styles communs Joueur/Admin/Projecteur/Sécurité : Interface Joueur (missions, modales Outils dont la modale Médecin `--medecin`, boutons `.btn-kill`/`.btn-sabotage`/`.btn-cameras` de `#modal-outils-imposteur`), Conseil (`.player-council-screen`/`.projector-council-screen`/`.security-council-screen`, Phases 1/2), Sabotage (`.player-sabotage-screen`/`.projector-sabotage-screen`, alerte rouge clignotante + bouton `.btn-diagnostic` insipide "Diagnostic / Outils" ; `z-index` de `.player-sabotage-screen` volontairement inférieur à celui des modales Outils pour que `#modal-outils-imposteur` puisse s'afficher PAR-DESSUS lors du clic Caméléon), flash rouge Kill (`.player-killed-flash`), écran de victoire (`.player-victory-screen`/`.projector-victory-screen`/`.security-victory-screen`), animation d'éjection Projecteur (`.projector-eject-screen` : étoiles CSS en `radial-gradient` animées + photo en `@keyframes eject-photo-fly` traversant l'écran en 5s), grille Projecteur. |
| `admin.css` | Styles du panneau admin : onglets, CRUD, Lancer Partie (Configuration/Lobby/Dashboard), barre Conseil (`.dashboard-council-bar`), boutons `.btn-dashboard-action--imposteurs`/`--conseil-appel`/`--conseil-fin`, bouton Sabotage `.btn-dashboard-action--sabotage` (variante `--sabotage-actif` clignotante quand `sabotage_actif = 1`, texte "Résoudre le Sabotage"), bouton Salle de Sécurité `.btn-dashboard-action--cameras` (variante `--cameras-actif` clignotante quand `brouillage_cameras = 1`, texte "Réparer les Caméras" — même code couleur que le Sabotage, mécanique indépendante), lien `.btn-dashboard-action--securite` ("Ouvrir la Sécurité"), panneau de détail joueur. |
| `security.css` | Styles propres à la Salle de Sécurité (grille de caméras `.security-camera-grid`/`.security-cam`, placeholder "Caméra éteinte" `.security-cam__offline`) et à l'effet de brouillage `.security-jam-overlay` (neige TV : bruit SVG `feTurbulence` en `data:image/svg+xml` animé par `background-position`, scanlines en `repeating-linear-gradient`, texte rouge clignotant). Les écrans Conseil/Victoire réutilisent les classes partagées de `main.css` (`.security-council-screen`/`.security-victory-screen`) — ce fichier ne couvre QUE ce qui est spécifique à cette page. |

### `public/js/`

| Fichier | Rôle |
|---------|------|
| `login.js` | Charge `GET /api/jeu/etat-public` (seul appel API sans authentification du projet, renommé depuis `GET /api/conseil/etat-public`) au chargement — `chargerEtatJeuInitial()` affiche `#login-council-screen` si `en_conseil`, sinon `#login-sabotage-screen` si `sabotage_actif` (le Conseil reste prioritaire). Écoute ensuite les évènements socket globaux `council:called`/`council:audio_stopped`/`council:ended`/`sabotage:started`/`sabotage:ended`/`game:ended` pour afficher/masquer ces deux écrans par-dessus le formulaire — utile pour une borne fixe qui se retrouve sur la page de connexion pendant qu'un Conseil ou un Sabotage se déroule (le formulaire reste fonctionnel, juste visuellement masqué ; chaque écran a son propre lien "Administration ?" pour le révéler localement sans attendre la fin de l'évènement). Ne réagit PAS au brouillage des caméras (`camera:jammed`/`camera:fixed`), sans rapport avec la page de connexion. Soumission formulaire → `POST /api/login` → redirection admin ou joueur. |
| `player.js` | Interface Joueur. `chargerState()` bascule entre 4 écrans plein écran selon `data.jeu` : `null` → erreur ; `en_conseil` → écran Conseil (audio joué uniquement si `phase_conseil === 'appel'`) ; `sabotage_actif` (et pas de Conseil) → écran Sabotage (`afficherEcranSabotage`, audio `sabotage.mp3` en boucle) ; sinon → écran de jeu normal. Bouton "Outils" ouvre la modale Médecin si `role === 'medecin'` (sinon la logique Imposteur/générique existante). Dans `#modal-outils-imposteur`, `ouvrirModalImposteur()` masque `#btn-sabotage` si un Sabotage est déjà actif ET `#btn-cameras` si les caméras sont déjà brouillées (deux mécaniques indépendantes, chacune avec son propre drapeau `jeuActuel.sabotage_actif`/`jeuActuel.brouillage_cameras`). Bouton `#btn-cameras` ("📡 Brouiller les Caméras") → `PUT /api/player/cameras/jam` : ne change AUCUN écran côté téléphone (contrairement au Sabotage), seule `views/security` réagit visuellement à `camera:jammed`. Bouton `#btn-diagnostic` (visible uniquement sur l'écran Sabotage) : pour un Crewmate/Médecin, simple `alert("Erreur système. Veuillez réparer physiquement.")` ; pour un Imposteur, ouvre `#modal-outils-imposteur` PAR-DESSUS l'écran rouge — c'est le seul moyen de tuer (ou de brouiller les caméras) pendant un Sabotage sans révéler son rôle aux autres joueurs qui regardent son téléphone. Écoute `player:killed`/`player:eliminated` (flash rouge ~2s puis passage en mort), `medecin:etat-joueurs` (rafraîchit la modale Médecin si ouverte), `council:called` (Phase 1 — écran Conseil + audio), `council:audio_stopped` (Phase 2 — coupe l'audio, reste sur l'écran Conseil), `council:ended` (recharge l'état complet, retour au jeu ou à l'écran Sabotage si celui-ci est toujours actif), `sabotage:started`/`sabotage:ended` (affiche/masque l'écran Sabotage et son audio), `camera:jammed`/`camera:fixed` (met juste à jour `jeuActuel.brouillage_cameras` et la visibilité de `#btn-cameras` si la modale Imposteur est ouverte — aucun écran affecté), `game:ended` (écran de victoire avec image/titre/avatars/musique pendant ~12s puis déconnexion + retour accueil, ou déconnexion immédiate si `resultat` est `null` — terminaison manuelle sans victoire). |
| `admin.js` | Rejoint `room:admin` (`admin:join`) à la connexion. Tableau de bord Live : `renderCouncilBar()` affiche/masque la barre Conseil et son bouton "Éteindre l'audio" selon `phase_conseil`, et désactive `#dashboard-conseil` ("Appeler un Conseil") tant qu'un Conseil est déjà en cours ; `renderSabotageButton()` bascule le texte/la classe du bouton `#dashboard-sabotage` entre "💣 Sabotage" et "🛠️ Résoudre le Sabotage" (variante clignotante `--sabotage-actif`) selon `partieActuelle.sabotage_actif` ; `renderCamerasButton()` bascule de la même façon `#dashboard-cameras` entre "📡 Brouiller les Caméras" et "🛠️ Réparer les Caméras" (variante `--cameras-actif`) selon `partieActuelle.brouillage_cameras` (mécanique indépendante du Sabotage). Boutons globaux → `PUT .../conseil/appeler` (Admin déclenche la Phase 1 sans passer par le téléphone d'un joueur), `PUT .../sabotage/toggle` (bascule `sabotage_actif`, active ou résout le Sabotage), `PUT .../cameras/toggle` (bascule `brouillage_cameras`, brouille ou répare la Salle de Sécurité). Boutons Conseil → `PUT .../conseil/audio-off`, `PUT .../conseil/terminer`, `PUT .../victoire-manuelle/imposteurs`. Le bouton "Éliminer"/"Éjecter" du panneau de détail choisit l'endpoint (`/eliminer` ou `/ejecter`) selon `partieActuelle.en_conseil`. Écoute `council:called`/`council:audio_stopped`/`council:ejection`/`council:ended` (met à jour la barre Conseil et la carte du joueur éjecté), `sabotage:started`/`sabotage:ended` (met à jour `partieActuelle.sabotage_actif` et rappelle `renderSabotageButton`), `camera:jammed`/`camera:fixed` (idem pour `partieActuelle.brouillage_cameras` et `renderCamerasButton`) en plus des événements existants (`game:started`, `mission:updated`, `mission:validated:admin`, `player:eliminated`, `game:ended`). |
| `projector.js` | Charge **`GET /api/projector/etat-actuel`** (jamais `/api/jeu/en-cours`) : la grille affiche toujours `etat_affiche`. Écrans plein écran mutuellement exclusifs gérés par `afficherAttente`/`afficherContenu`/`afficherEcranConseil`/`afficherEcranSabotage`/`afficherEcranVictoire`. `chargerDashboard()` affiche l'écran Sabotage si `sabotage_actif` et pas de Conseil en cours. Écoute `council:called` (Phase 1 — écran "Conseil en cours" + audio en boucle, masque l'écran Sabotage s'il était affiché), `council:audio_stopped` (Phase 2 — remplace `partieActuelle` par la vue à jour reçue du serveur, affiche enfin la grille avec les morts grisés), `council:ejection` (Phase 3 — mise en **file** `mettreEnFileEjection` pour ne jamais superposer deux animations : fond noir, étoiles CSS, photo qui traverse l'écran en 5s avec le nom, son `eject.mp3` — **aucun check de fin de partie déclenché ici**), `council:ended` (retour à la grille normale, ou à l'écran Sabotage si `partieActuelle.sabotage_actif` est toujours vrai), `sabotage:started`/`sabotage:ended` (affiche/masque la grosse alerte rouge plein écran + audio `sabotage.mp3` en boucle, masque la barre de progression globale), `game:ended` (écran de victoire si `resultat` est renseigné, sinon attente). Ne réagit PAS au brouillage des caméras (`camera:jammed`/`camera:fixed`) — seule `views/security` y est sensible. |
| `security.js` | Salle de Sécurité — page purement passive. `construireGrilleCameras()` génère les 4 cartes caméras (`cam1`…`cam4`) dynamiquement dans `#security-camera-grid`. Chaque bouton "Allumer"/"Éteindre" injecte/vide `iframe.src = ` `` `${MEDIAMTX_BASE_URL}/${idCam}/` `` où `MEDIAMTX_BASE_URL` vaut `` `http://${window.location.hostname}:8889` `` — **l'IP est déduite dynamiquement de l'URL courante**, jamais codée en dur, pour fonctionner depuis n'importe quel poste du réseau local pointant vers ce même serveur MediaMTX. `chargerEtatInitial()` (appelée au chargement ET à chaque `connect` du socket) appelle `GET /api/jeu/etat-public` pour restaurer l'écran Conseil et/ou l'effet de brouillage en cas de reconnexion (état lu depuis la BDD, jamais depuis le cache navigateur). Écoute `council:called`/`council:audio_stopped`/`council:ended` (affiche/masque `#security-council-screen`, masque toute la grille de caméras pendant le Conseil), `camera:jammed`/`camera:fixed` (affiche/masque `#security-jam-overlay`, l'effet "neige TV"), `game:ended` (écran de victoire `#security-victory-screen` pendant ~20s). |
| `common/back-button-prevention.js` | `history.pushState` + interception `popstate` (anti-retour arrière). |

### `public/audio/`

| Fichier | Rôle |
|---------|------|
| `council.mp3` | Conseil Phase 1 — boucle sur téléphones + Projecteur, coupée à la Phase 2. *(à fournir, cf. `public/audio/README.md`)* |
| `sabotage.mp3` | Sabotage — boucle sur téléphones (`#player-sabotage-screen`) + Projecteur (`#projector-sabotage-screen`) tant que `sabotage_actif = 1`, coupée dès `sabotage:ended`. *(à fournir)* |
| `eject.mp3` | Animation d'éjection Projecteur, ~5s, joué une fois. *(à fournir)* |
| `victory_impostors.mp3` / `victory_crewmates.mp3` | Écran de victoire, joué une fois selon le camp gagnant. *(à fournir)* |
| `README.md` | Détaille le rôle, le comportement (boucle ou une fois) et la durée conseillée de chaque fichier attendu. |

### `public/images/`

| Chemin | Rôle |
|--------|------|
| `background/login-bg.jpg` | Image de fond page de connexion. |
| `victory_impostors.png` | Écran de victoire (camp Imposteurs) — Téléphones + Projecteur. |
| `victory_crewmates.png` | Écran de victoire (camp Crewmates) — Téléphones + Projecteur. |
| `.gitkeep` | Placeholders pour versionner les dossiers vides. |

### `public/img/avatars/` et `public/img/missions/`

Inchangés : avatars joueurs (`avatar-<timestamp>-<random>.<ext>`) et images de mission (`mission-<timestamp>-<random>.<ext>`), uploadés via `upload.middleware.js`.

---

## Base de données

Schéma complet dans `amongus.sql` (installations neuves). Pour une base déjà existante, appliquer les migrations du dossier `migrations/` dans l'ordre chronologique de leur nom de fichier :

```bash
mysql -u <user> -p amongus < migrations/2026_07_12_conseil_et_fin_de_partie.sql
mysql -u <user> -p amongus < migrations/2026_07_13_roles_speciaux.sql
```

10 tables principales :

| Table | Rôle |
|-------|------|
| `joueurs` | Comptes (nom, mdp, photo, flag `Admin`). Source d'auth. |
| `jeu` | Parties. Colonnes clés : `statut` (`attente`/`en_cours`/`termine`), `en_conseil` (0/1), **`phase_conseil`** (`NULL`/`'appel'`/`'revele'` — sous-état du Conseil), **`sabotage_actif`** (0/1 — Sabotage en cours, indépendant du Conseil), **`brouillage_cameras`** (0/1 — brouillage de la Salle de Sécurité, **indépendant** à la fois du Conseil et du Sabotage classique, cf. Flux clés), **`resultat`** (`NULL`/`'crewmates'`/`'imposteurs'`, renseigné uniquement quand `statut = 'termine'`). |
| `participation_jeu` | Lien joueur ↔ partie (rôle, `etat` réel vivant/mort, score, et **`etat_affiche`** — état "public" utilisé UNIQUEMENT par le Projecteur : reste à `'en vie'` pendant toute la phase de jeu même si `etat` vaut déjà `'mort'`, et n'est synchronisé sur `etat` qu'à la Phase 2 du Conseil, ou immédiatement lors d'une Éjection). Colonnes rôles : **`id_partenaire_amoureux`** (lien réciproque entre les deux Amoureux), **`sherif_tir_utilise`** (0/1 — tir unique du Shérif). |
| `roles` | Catalogue des rôles (`imposteur`, `crewmate`, `medecin`, `sherif`, `amoureux`, `maire`, `tapageur`, `ingenieur`, `docteur`…). |
| `defis` | Missions/défis (type, consigne, données JSON). |
| `selection_defis_partie` | Défis activés pour une partie donnée. |
| `selection_roles_partie` | Rôles activés pour une partie donnée. |
| `suivi_missions` | Progression missions par joueur et par partie. |
| `historique_jeu` | Journal des actions en partie (audit). |

---

## Flux clés

### Authentification
1. `POST /api/login` → vérif BDD → `req.session.joueur`
2. Redirection `/admin` (Admin=1) ou `/joueur`
3. Pages protégées : middleware redirect si pas de session
4. `POST /api/logout` → destroy session + clear cookie

### Rooms Socket.io
1. Joueur : `player:join` → room `player:<id_joueur>` (au chargement de la page ET à chaque reconnexion `socket.on('connect')`).
2. Admin : `admin:join` → room `room:admin`.
3. Projecteur : `projector:join` → room `room:projector`.
4. Les contrôleurs ciblent une room via `getIO().to('room:xxx').emit(...)` pour les infos sensibles (écran rouge Kill, modale Médecin), et `getIO().emit(...)` (global) pour les infos publiques (missions, Conseil, victoire).

### Refonte de l'affichage des morts — Projecteur vs. réalité
**Principe : le Projecteur ne doit jamais révéler un mort en direct pendant la phase de jeu.**
- `participation_jeu.etat` = vérité absolue, mise à jour immédiatement (Kill, élimination Admin, Éjection) — utilisée pour les conditions de victoire, le Tableau de bord Admin (`construireDashboard`) et la modale Médecin (`construireVueMedecin`).
- `participation_jeu.etat_affiche` = ce que voit le Projecteur (`construireVueProjecteur`, `GET /api/projector/etat-actuel`) — reste `'en vie'` jusqu'à ce que :
  - soit la Phase 2 du Conseil synchronise `etat_affiche = etat` pour TOUT le monde (`declencherAudioOffConseil`) ;
  - soit une Éjection (Phase 3) mette à jour `etat_affiche` pour CE joueur uniquement (`ejecterJoueur`), déjà accompagnée de l'animation plein écran qui masque la transition.

### Flux Kill Imposteur (en pleine partie, hors Conseil)
1. `PUT /api/player/kill/:id_cible` (`player.controller.js#kill`) — vérifie Imposteur vivant, cible non-imposteur vivante, `en_conseil = 0`.
2. `participation_jeu.etat = 'mort'` pour la cible (`etat_affiche` intact).
3. Émissions ciblées : `player:killed` → room `player:<id_cible>` (écran rouge ~2s côté victime) ; `player:eliminated` → room `room:admin` (carte grisée sur le Tableau de bord Live) ; `medecin:etat-joueurs` → chaque room `player:<id_medecin>` (modale "Outils" à jour si ouverte). **Le Projecteur et les autres joueurs ne reçoivent rien.**
4. Appel de `verifierEtDeclarerVictoire` (**déclencheur n°2**) — si Imposteurs vivants ≥ Autres vivants, victoire immédiate (`game:ended`).

### Élimination manuelle Admin (hors Conseil)
Même principe que le Kill (pas de check de victoire immédiat côté Admin actuellement — l'élimination manuelle hors-Conseil n'est pas un des 3 déclencheurs officiels, elle sert surtout au débogage/rattrapage) : `PUT /jeu/:id_jeu/joueur/:id_joueur/eliminer`, bloqué si `en_conseil = 1` (message : "Utilise Éjecter pendant un Conseil"), notifie `room:admin` + la victime + les Médecins.

### Le Conseil — Phase 1 : Déclenchement (`council:called`)
1. N'importe quel joueur vivant clique "📢 Appeler le Conseil" → `PUT /api/player/conseil` (`player.controller.js#appelerConseil`).
2. `jeu.en_conseil = 1`, `jeu.phase_conseil = 'appel'`.
3. `council:called` émis **globalement** : chaque téléphone masque tout son écran de jeu au profit de `#player-council-screen` ("Conseil en cours", audio `council.mp3` en boucle) ; le Projecteur bascule sur `#projector-council-screen` (même audio en boucle). Aucune information de jeu n'est accessible pendant cette phase (missions, Outils…).

### Le Conseil — Phase 2 : Révélation (`council:audio_stopped`)
1. L'Admin clique "🔇 Éteindre l'audio (Voir les morts)" (barre Conseil du Tableau de bord Live) → `PUT /jeu/:id/conseil/audio-off` (`jeu.controller.js#declencherAudioOffConseil`).
2. `participation_jeu.etat_affiche = etat` pour TOUS les participants (révèle en une fois toutes les morts survenues depuis le Conseil précédent), `jeu.phase_conseil = 'revele'`.
3. `council:audio_stopped` émis globalement avec la vue Projecteur à jour (`construireVueProjecteur`) : le Projecteur coupe l'audio et affiche enfin la grille des joueurs, victimes grisées. Les téléphones coupent aussi l'audio mais restent sur l'écran "Conseil en cours" (l'accès aux missions ne revient qu'à la Phase 3/fin de Conseil).

### Le Conseil — Phase 3 : Éjection par vote (`council:ejection`)
1. Sur le Tableau de bord Live, pendant un Conseil, le bouton du panneau de détail devient "🚀 Éjecter ce joueur" → `PUT /jeu/:id_jeu/joueur/:id_joueur/ejecter` (`jeu.controller.js#ejecterJoueur`).
2. `participation_jeu.etat = 'mort'` **et** `etat_affiche = 'mort'` pour le joueur ciblé.
3. `council:ejection` émis **globalement** (seul cas où le Projecteur reçoit un changement d'état en direct) : le Projecteur joue l'animation plein écran (fond noir, étoiles CSS, photo traversant l'écran avec "[NOM] A ÉTÉ ÉJECTÉ", son `eject.mp3`, ~5s — mise en file si plusieurs éjections rapprochées). `notifierMedecins` met à jour la modale Médecin.
4. **Aucun check de victoire ici** — volontairement, pour laisser l'animation se terminer sans être interrompue par un écran de victoire.
5. Bouton "✅ Fin de Conseil" → `PUT /jeu/:id/conseil/terminer` (`jeu.controller.js#terminerConseil`) : `jeu.en_conseil = 0`, `jeu.phase_conseil = NULL`, puis `verifierEtDeclarerVictoire` (**déclencheur n°3**). Si victoire → `game:ended` (pas de `council:ended`, pour éviter un flash de l'UI de jeu juste avant l'écran de victoire). Sinon → `council:ended` émis globalement : téléphones et Projecteur reprennent l'affichage normal (missions / grille à jour).

### Reconnexion pendant un Conseil
Le Conseil est un état de la BDD (`jeu.en_conseil`/`phase_conseil`), jamais du cache navigateur : si un joueur recharge sa page ou se reconnecte pendant un Conseil, `GET /api/player/state` renvoie `jeu.en_conseil = true`, et `player.js#chargerState` affiche directement `#player-council-screen` — impossible d'accéder aux missions ou au menu Outils tant que le Conseil n'est pas terminé côté serveur. Même logique côté Projecteur (`GET /api/projector/etat-actuel`).

Cas particulier des **bornes fixes** (pas de téléphone personnel) : à la fin d'un Conseil, tout joueur (jamais l'Admin) est automatiquement déconnecté (`player.js#forcerReconnexionFinConseil` → `POST /api/logout` puis retour à `/`) pour éviter qu'un autre joueur hérite de la session encore ouverte sur la borne. Or la page `/` (non authentifiée) n'a par nature aucune information sur l'état de la partie — d'où `GET /api/jeu/etat-public` (seule route sans authentification du projet, renommée depuis `GET /api/conseil/etat-public`, ne renvoie que `{ en_conseil, phase_conseil, sabotage_actif }`) : `login.js` l'appelle au chargement et écoute aussi les évènements socket globaux (`council:called`/`council:audio_stopped`/`council:ended`/`sabotage:started`/`sabotage:ended`/`game:ended`, reçus par n'importe quel client connecté, authentifié ou non) pour afficher `#login-council-screen` ou `#login-sabotage-screen` par-dessus le formulaire tant que le Conseil ou le Sabotage suivant n'est pas terminé. Le formulaire reste techniquement fonctionnel (juste masqué visuellement, `pointer-events` bloqués par l'overlay) ; chaque écran a son propre lien discret "Administration ?" qui le révèle localement sans jamais toucher à l'état serveur, pour ne jamais bloquer l'accès Admin.

### Le Sabotage — Interface Caméléon
**Principe : masquer l'écran de jeu derrière une fausse alerte système, sans jamais figer le jeu — et surtout sans démasquer les Imposteurs qui doivent pouvoir continuer à tuer.**
1. **Déclenchement** — deux origines possibles pour le même événement `sabotage:started` :
   - Un Imposteur vivant clique "💣 Sabotage" dans `#modal-outils-imposteur` → `PUT /api/player/sabotage` (`player.controller.js#sabotage`), bloqué pendant un Conseil ou si un Sabotage est déjà actif.
   - L'Admin clique "💣 Sabotage" dans la barre d'actions globales du Tableau de bord Live → `PUT /jeu/:id/sabotage/toggle` (`jeu.controller.js#basculerSabotage`).
   - Dans les deux cas : `jeu.sabotage_actif = 1`, puis `sabotage:started` émis **globalement**.
2. **Effet côté téléphones** — chaque joueur (quel que soit son rôle, vivant ou mort) bascule sur `#player-sabotage-screen` : alerte rouge clignotante plein écran, audio `sabotage.mp3` en boucle, missions et modales "Outils" habituelles totalement masquées. Le bouton `#btn-diagnostic` ("🛠️ Diagnostic / Outils") est le SEUL point d'interaction visible sur cet écran, identique pour tous — c'est le Caméléon :
   - Crewmate/Médecin → `alert("Erreur système. Veuillez réparer physiquement.")`, rien d'autre ne se passe (message purement narratif, aucun appel serveur).
   - Imposteur vivant → ouvre `#modal-outils-imposteur` PAR-DESSUS l'écran rouge (`z-index` de la modale supérieur à celui de `.player-sabotage-screen`), lui permettant de tuer (`PUT /api/player/kill/:id_cible`, non bloqué par le Sabotage) sans que personne à proximité ne puisse deviner qu'il s'agit d'autre chose que d'un "diagnostic".
3. **Effet côté Projecteur** — `#projector-sabotage-screen` remplace entièrement `#projector-content` (grille + barre de progression globale masquées), grosse alerte rouge clignotante "SABOTAGE EN COURS" + audio `sabotage.mp3` en boucle.
4. **Effet côté page de connexion** — `#login-sabotage-screen` masque le formulaire pour toute borne fixe déconnectée entre-temps (cf. section reconnexion ci-dessus).
5. **Résolution** — uniquement via l'Admin (aucun joueur ne peut résoudre un Sabotage lui-même, contrairement au déclenchement) : re-clic sur le même bouton, devenu "🛠️ Résoudre le Sabotage" → `PUT /jeu/:id/sabotage/toggle` bascule `jeu.sabotage_actif = 0` et émet `sabotage:ended` **globalement** : tous les écrans (téléphones, Projecteur, page de connexion) coupent l'audio et retrouvent leur affichage précédent (jeu normal, ou écran Conseil si un Conseil était entre-temps déclenché — le Conseil reste toujours prioritaire sur le Sabotage).
6. **Aucune condition de victoire automatique liée au Sabotage** : c'est le bouton manuel Admin "🔪 Victoire Imposteurs (Sabotage non réparé)" (`declarerVictoireManuelle`) qui couvre le cas d'un Sabotage jamais résolu à temps — décision humaine de l'animateur, pas un timer automatique.

### La Salle de Sécurité — Brouillage des caméras (`camera:jammed`/`camera:fixed`)
**Principe : une mécanique de Sabotage dédiée à la Salle de Sécurité, totalement indépendante du Sabotage classique (`sabotage_actif`) — les deux peuvent être actifs en même temps, et n'affectent ni les mêmes écrans ni les mêmes joueurs.**
1. **Déclenchement** — deux origines possibles pour le même événement `camera:jammed` :
   - Un Imposteur vivant clique "📡 Brouiller les Caméras" dans `#modal-outils-imposteur` → `PUT /api/player/cameras/jam` (`player.controller.js#brouillerCameras`), bloqué pendant un Conseil ou si les caméras sont déjà brouillées.
   - L'Admin clique "📡 Brouiller les Caméras" dans la barre d'actions globales du Tableau de bord Live → `PUT /jeu/:id/cameras/toggle` (`jeu.controller.js#basculerBrouillageCameras`).
   - Dans les deux cas : `jeu.brouillage_cameras = 1`, puis `camera:jammed` émis **globalement**.
2. **Effet côté Salle de Sécurité** (`views/security`, SEUL écran concerné) — `#security-jam-overlay` recouvre TOUTE la grille de caméras : effet "neige TV" en pur CSS (bruit SVG `feTurbulence` animé, scanlines) + texte rouge clignotant "SIGNAL PERDU — SABOTAGE EN COURS".
3. **Aucun effet côté téléphones, Projecteur ou page de connexion** — contrairement au Sabotage classique, cette mécanique ne masque RIEN d'autre : les missions, le jeu normal et la surveillance vidéo sont deux systèmes indépendants dans la fiction du jeu (l'Imposteur qui coupe les caméras de sécurité n'empêche pas les Crewmates de continuer leurs missions).
4. **Résolution** — uniquement via l'Admin (même principe que le Sabotage classique) : re-clic sur le même bouton, devenu "🛠️ Réparer les Caméras" → `PUT /jeu/:id/cameras/toggle` bascule `jeu.brouillage_cameras = 0` et émet `camera:fixed` **globalement** : `#security-jam-overlay` disparaît, les flux vidéo (déjà allumés ou non) reprennent normalement.
5. **Aucune condition de victoire liée au brouillage des caméras** — purement scénique/narratif, aucun impact sur `victoire.service.js`.

### Le rôle Médecin — Monitoring
1. `getState` (`GET /api/player/state`) inclut `joueurs` (= `construireVueMedecin`, état **réel** de tous les participants) uniquement si `role === 'medecin'`.
2. Le bouton "🛠️ Outils" du Médecin ouvre `#modal-outils-medecin` (liste avec 💀/❤️ par joueur) — sa vue de jeu principale (missions, formulaire) reste strictement identique à celle de tous les autres rôles (aucune fuite d'information par Screen-Peeking).
3. `notifierMedecins(idJeu)` (appelée après Kill, élimination Admin, Éjection) émet `medecin:etat-joueurs` à la room `player:<id_medecin>` de chaque Médecin de la partie : la modale se met à jour en direct si elle est déjà ouverte.

### Rôles spéciaux Crewmate — Vue joueur et effets
**Affichage permanent** : `#player-role-badge` (nom + description du rôle, toujours visible sur l'écran de jeu) + modale `#modal-outils-role` (bouton "🛠️ Outils", sauf Imposteur vivant → modale secrète existante, et Médecin → Monitoring).

**Règle générale** : les capacités actives sont **indisponibles** si le joueur est mort, si un **Conseil** est en cours, ou si un **Sabotage** est actif — **sauf l'Ingénieur**, qui peut résoudre le Sabotage / réparer les caméras justement pendant ces phases.

| Rôle | Effet | Fichiers clés |
|------|-------|---------------|
| **Shérif** | Un tir par partie (`sherif_tir_utilise`). Cible Imposteur → cible morte, Shérif survit. Sinon → Shérif mort. Bloqué Conseil + Sabotage. | `player.controller.js#sherifKill`, `#modal-outils-role`, `roles.service.js#appliquerMort` |
| **Amoureux** | Couple lié (`id_partenaire_amoureux`, 2 slots à la création). Cascade : la mort de l'un tue l'autre (Kill, Admin, Éjection, vote). | `roles.service.js#appliquerMort`, `jeu.controller.js#distribuerRoles` |
| **Maire** | Vote double au Conseil (mode `vote` uniquement) — comptage pondéré dans `cloturerVoteConseil`. Indication côté `#player-vote-screen`. | `jeu.controller.js#cloturerVoteConseil` |
| **Tapageur** | À sa mort : `tapageur:mort` émis **globalement** (alerte sur tous les téléphones). | `roles.service.js#notifierMortTapageur`, `player.js` |
| **Ingénieur** | `PUT /player/sabotage/resoudre` (si `sabotage_actif`) et `PUT /player/cameras/reparer` (si `brouillage_cameras`). Bouton Caméléon `#btn-diagnostic` ouvre la modale Ingénieur pendant un Sabotage. | `player.controller.js`, `player.js` |
| **Docteur** | Placeholder UI (« historique des morts bientôt disponible »). Journal serveur via `historique_jeu` (`historique.service.js`) — non exposé au joueur pour l'instant. | `historique.service.js`, `#modal-role-actions-docteur` |
| **Médecin** | Inchangé — Monitoring en direct (distinct du Docteur). | `medecin.service.js` |

Toute mort passe par `roles.service.js#appliquerMort` (Kill Imposteur, tir Shérif, élimination Admin, éjection Conseil/vote) pour appliquer cascade Amoureux, journal historique et notification Tapageur de façon cohérente.

### Conditions de Fin de Partie — Les 3 déclencheurs (`victoire.service.js#verifierEtDeclarerVictoire`)
Appelée à exactement 3 moments, jamais ailleurs :
1. **Mission validée** (`player.controller.js#submitMission`) — Barre Globale à 100 % (ou plus aucun Imposteur en vie) → Victoire Crewmates.
2. **Kill Imposteur** (`player.controller.js#kill`) — Imposteurs vivants ≥ Autres vivants → Victoire Imposteurs.
3. **Fin de Conseil** (`jeu.controller.js#terminerConseil`) — les deux conditions ci-dessus, après les Éjections par vote.

En cas de victoire : `jeu.statut = 'termine'`, `jeu.resultat` renseigné, `jeu.en_conseil = 0`, émission globale de `game:ended` (`{ id_jeu, resultat, victors }`). Tous les écrans SAUF l'Admin affichent l'écran de victoire plein écran (image `victory_impostors.png`/`victory_crewmates.png`, titre, avatars des gagnants, musique) puis se déconnectent automatiquement et retournent à l'accueil après un délai. L'Admin revient directement à la vue Configuration (pas d'écran de victoire côté animateur). Le bouton manuel "🔪 Victoire Imposteurs (Sabotage non réparé)" (`declarerVictoireManuelle`) déclenche exactement le même effet sans passer par les conditions automatiques.

### Terminaison manuelle sans victoire (`terminerPartie`)
Bouton Admin "Terminer la partie" — `jeu.statut = 'termine'`, `resultat = null`, `game:ended` émis avec `resultat: null`. Les clients détectent l'absence de `resultat` : pas d'écran de victoire, déconnexion immédiate et retour à l'accueil (téléphones), retour à l'attente (Projecteur), retour à la Configuration (Admin).

### WebSockets et progression des missions
1. Formulaire de mission (identique Crewmate/Imposteur) → `PUT /api/player/mission/:id/submit`.
2. Bypass furtif inchangé (Imposteur toujours "réussi", autres rôles vérifiés côté serveur). Émission `mission:updated`.
3. Appel de `verifierEtDeclarerVictoire` (déclencheur n°1).
4. `player.js`, `admin.js`, `projector.js` réagissent chacun à `mission:updated` pour leur propre affichage (barre personnelle/globale, jamais de chiffres sur le Projecteur).

---

## État actuel / zones à développer

| Zone | Statut |
|------|--------|
| Auth HTTP + sessions | ✅ Fonctionnel |
| Anti-cache + anti-retour arrière | ✅ Fonctionnel |
| Interface Joueur (missions, bypass furtif Imposteur, menu Outils, état mort) | ✅ Fonctionnel |
| Interface Joueur — KILL / Sabotage / Appeler le Conseil | ✅ Fonctionnel, bloqués pendant un Conseil (le KILL reste autorisé pendant un Sabotage, via le bouton "Diagnostic / Outils") |
| Rôle Médecin (Monitoring — modale "Outils" avec état réel en direct) | ✅ Fonctionnel (`medecin.service.js`, `medecin:etat-joueurs`) |
| Rôles spéciaux (Shérif, Amoureux, Maire, Tapageur, Ingénieur, Docteur) | ✅ Fonctionnel (`roles.service.js`, `#modal-outils-role`, migration `2026_07_13_roles_speciaux.sql`) — **Docteur** : historique UI à venir (`historique.service.js` prêt côté serveur) |
| Refonte affichage des morts (Projecteur ne révèle rien avant le Conseil) | ✅ Fonctionnel (`etat` vs `etat_affiche`, `construireVueProjecteur`) |
| Le Conseil — Phase 1 (Appel) | ✅ Fonctionnel (`council:called`, audio en boucle téléphones + Projecteur) |
| Le Conseil — Phase 2 (Révélation) | ✅ Fonctionnel (`council:audio_stopped`, bouton Admin dédié) |
| Le Conseil — Phase 3 (Éjection + animation Projecteur) | ✅ Fonctionnel (`council:ejection`, file d'animation, aucun check de victoire) |
| Le Conseil — Fin de Conseil | ✅ Fonctionnel (`council:ended` ou `game:ended` selon le résultat du check de victoire) |
| Reconnexion pendant un Conseil (téléphone + Projecteur) | ✅ Fonctionnel (état lu depuis la BDD, jamais depuis le cache navigateur) |
| Conditions de Fin de Partie (3 déclencheurs + victoire manuelle) | ✅ Fonctionnel (`victoire.service.js`) |
| Écran de victoire (image + musique + avatars, tous écrans sauf Admin) | ✅ Fonctionnel — **fichiers audio à fournir** (cf. `public/audio/README.md`) |
| Admin — onglets "Gestion des Joueurs"/"Gestion des Missions" | ✅ Fonctionnel |
| Admin — "Lancer Partie" (Configuration/Lobby/Dashboard/Conseil/Victoire manuelle) | ✅ Fonctionnel |
| Handlers Socket.io (rooms `player:<id>`/`room:admin`/`room:projector`) | ✅ Fonctionnel |
| Le Sabotage — déclenchement (Imposteur ou Admin), interface Caméléon (téléphones + Projecteur + page de connexion), résolution (Admin) | ✅ Fonctionnel (`sabotage:started`/`sabotage:ended`, `jeu.sabotage_actif`) — **fichier audio à fournir** (`public/audio/sabotage.mp3`, cf. `public/audio/README.md`) |
| Sabotage — réparation physique / échec / impact sur la victoire | 🔶 Pas de condition de victoire automatique dédiée (seul le bouton manuel "Victoire Imposteurs (Sabotage non réparé)" couvre ce cas — la "réparation" est un geste physique réel dans la salle, hors du système) |
| Salle de Sécurité (Caméras WebRTC) — grille de caméras, brouillage/réparation (Imposteur ou Admin) | ✅ Fonctionnel (`views/security`, `camera:jammed`/`camera:fixed`, `jeu.brouillage_cameras`) — nécessite un serveur [MediaMTX](https://github.com/bluenviron/mediamtx) lancé à part (cf. `mediamtx.yml` et README) et des caméras RTSP configurées dans `.env` |

---

## Où modifier quoi ?

| Besoin | Fichier(s) cible(s) |
|--------|---------------------|
| Nouvelle route API | `api.routes.js` + controller dédié |
| Nouvelle page HTML | `views/` + `pages.routes.js` + `pages.controller.js` |
| Nouvel onglet admin | `views/admin/index.html` (`.admin-tab` + `.admin-panel`) + `admin.js` + `admin.css` |
| Upload de fichier (avatar, image mission…) | `upload.middleware.js` (config `multer`) + controller dédié |
| Action temps réel joueur | `player.handler.js` + `player.js` |
| Action temps réel admin | `admin.handler.js` + `admin.js` |
| Affichage projecteur | `projector.handler.js` + `projector.js` |
| Condition de victoire / fin de partie | `victoire.service.js` (jamais dans les contrôleurs directement) |
| Vue Médecin (Monitoring) | `medecin.service.js` + modale `#modal-outils-medecin` (`player.js`/`views/player/index.html`) |
| Rôles spéciaux (effets, attribution, UI) | `roles.service.js` + `historique.service.js` + `player.controller.js` + `jeu.controller.js` + `#modal-outils-role` / `#player-role-badge` (`player.js`, `main.css`) + chips admin (`admin.js`, `admin.css`) + `amongus.sql` + `migrations/2026_07_13_roles_speciaux.sql` |
| Logique du Conseil (Phases 1/2/3) | `jeu.controller.js` (Phases 2/3, Admin, + `appelerConseilAdmin`) + `player.controller.js#appelerConseil` (Phase 1) + `player.js`/`projector.js`/`admin.js` |
| Logique du Sabotage (déclenchement/résolution, écran Caméléon) | `player.controller.js#sabotage` (déclenchement Imposteur) + `jeu.controller.js#basculerSabotage` (déclenchement/résolution Admin) + `player.js`/`projector.js`/`login.js`/`admin.js` + `views/player/index.html` (`#player-sabotage-screen`, `#btn-diagnostic`) |
| Logique du brouillage des caméras (Salle de Sécurité) | `player.controller.js#brouillerCameras` (déclenchement Imposteur) + `jeu.controller.js#basculerBrouillageCameras` (déclenchement/résolution Admin) + `security.js` (seul écran réellement affecté) + `player.js`/`admin.js` (juste le bouton) + `views/player/index.html` (`#btn-cameras`) + `views/security/index.html` (`#security-jam-overlay`) |
| Règle d'accès | `auth.middleware.js` |
| Requête MySQL | Controller ou service concerné via `getDb()` + `db.util.js#query` |
| Nouvelle colonne / table | `amongus.sql` (installation neuve) **+** nouveau fichier dans `migrations/` (bases existantes) |
| Fichiers audio/images de jeu | `public/audio/` (voir `README.md` du dossier) et `public/images/` |
| Variable d'environnement | `.env.example` + doc README |
| Configuration des caméras (IP RTSP, flux WebRTC) | `.env` (`RTSP_CAMERA_*`) + `mediamtx.yml` (un `path` par caméra) + doc README |
