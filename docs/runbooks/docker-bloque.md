# SYLAS ne répond plus après un blocage de Docker

Quand s'en servir : la page de SYLAS ne se charge plus, sur le Mac comme sur le téléphone, alors qu'aucune mise à jour n'est en cours.

## 1. Docker répond-il ?

```bash
docker info | head -n 3
```

- Rien ne s'affiche, ou une erreur : Docker Desktop est figé. Menu Pomme › « Forcer à quitter… » › Docker, rouvre-le, attends deux minutes. S'il refuse encore de s'ouvrir, redémarre le Mac.
- Une version s'affiche : passe à l'étape 2.

## 2. Relancer, sans changer de version

```bash
~/Sylas/app/deploy/relancer.sh
```

Le script retrouve la version en service, redémarre ce qui est arrêté sur cette version, recrée Caddy et vérifie qu'il répond. Il ne construit rien et ne touche pas aux données. Attends qu'il rende la main avant de taper autre chose.

**Ne pas lancer `docker compose up` à la main sans `SYLAS_VERSION`** : sans numéro, compose prend l'image étiquetée `local`. Depuis le 29/12, `mettre-a-jour.sh` pose cette étiquette sur la dernière version réussie ; avant, elle pouvait désigner une très vieille image.

## Pourquoi Caddy

Caddy écoute dans le réseau du conteneur Tailscale (`network_mode: service:tailscale`). Si Tailscale redémarre sans lui, Caddy reste dans un réseau qui n'existe plus : tout est « Up », et Tailscale écrit en boucle `could not connect to local backend server at 127.0.0.1:443`. `compose.yaml` relance maintenant Caddy quand compose redémarre Tailscale ; après un redémarrage de Docker lui-même, c'est `relancer.sh` qui le fait.

## Éviter que ça revienne (Mac)

- Mac branché sur secteur : couper la veille, `sudo pmset -c sleep 0 disksleep 0` (l'écran peut toujours s'éteindre). Vérifier : `pmset -g | grep " sleep"`.
- Si Docker se fige encore : regarder la mémoire donnée à Docker Desktop (Réglages › Resources) et `docker stats --no-stream`.

## Panne du 29/12/2026 (pour mémoire)

Docker Desktop figé trois fois en dix minutes sur le Mac (veille réglée à 2 minutes). Après son redémarrage, Caddy ne répondait plus ; une relance à la main sans `SYLAS_VERSION` a redémarré le site sur une vieille image `local` pendant quelques minutes, sans perte de données (une ancienne version ignore les migrations qu'elle ne connaît pas).
