# Fichiers audio requis

Ce dossier est servi statiquement (`express.static('public')`) : tout fichier posé
ici est immédiatement accessible sur `/audio/<nom_du_fichier>`, sans redémarrage
du serveur.

Dépose les fichiers suivants (formats `.mp3` recommandés, compatibles avec tous
les navigateurs mobiles) :

| Fichier                     | Utilisé par                                      | Comportement                                                                 | Durée conseillée |
|------------------------------|---------------------------------------------------|-------------------------------------------------------------------------------|-------------------|
| `council.mp3`                | Téléphones + Projecteur (Conseil — Phase 1)       | Joué **en boucle** dès `council:called`, coupé à `council:audio_stopped`.     | 20–40 s (boucle)  |
| `eject.mp3`                  | Projecteur uniquement (Conseil — Phase 3)         | Joué **une fois** pendant l'animation d'éjection.                            | ~5 s              |
| `sabotage.mp3`                | Téléphones + Projecteur (Sabotage)               | Joué **en boucle** dès `sabotage:started`, coupé à `sabotage:ended`.         | 15–30 s (boucle)  |
| `victory_impostors.mp3`      | Téléphones + Projecteur (écran de victoire)       | Joué **une fois** si les Imposteurs gagnent.                                 | 10–20 s           |
| `victory_crewmates.mp3`      | Téléphones + Projecteur (écran de victoire)       | Joué **une fois** si les Crewmates gagnent.                                  | 10–20 s           |
| `vote.mp3`                   | Projecteur uniquement (Conseil — phase vote)      | Joué **une fois** à chaque vote enregistré (`council:player_voted`).         | 0,2–0,6 s         |

Aucune modification de code n'est nécessaire pour les sons en boucle / victoire :
les balises `<audio>` des vues
(`views/player/index.html`, `views/projector/index.html`) et les scripts
(`public/js/player.js`, `public/js/projector.js`) pointent déjà vers ces chemins.

Pour `vote.mp3`, le projecteur utilise un **pool de 6 lecteurs** : si plusieurs
joueurs votent en même temps, chaque vote déclenche son propre « tampon » et les
sons se superposent naturellement (comme dans Among Us). Au-delà de 6 votes
simultanés, le son le plus ancien est relancé depuis le début.

Si un fichier est absent, la lecture échoue silencieusement (`.catch(() => {})`
dans le code) : le jeu continue de fonctionner normalement, juste sans le son
correspondant.
