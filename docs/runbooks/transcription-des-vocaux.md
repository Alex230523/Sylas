# Transcription des vocaux (moteur local)

Quand : une fois, puis à chaque changement de version du moteur. Décision : [ADR 0066](../decisions/0066-transcription-locale-des-vocaux.md).

Un vocal demandé avec « Écouter » dans Messages est aussi écrit, par **whisper.cpp**, sur la machine de SYLAS. **Ni le son ni le texte n'en sortent** : le conteneur qui écoute n'a pas Internet. Sans ce moteur, tout le reste marche ; l'écran dit seulement que le vocal n'est pas transcrit.

Il faut : la relève 2.2 sur le Mac (c'est elle qui apporte le son), environ 1,5 Go de disque et 1 Go de mémoire libre pour Docker.

## 1. Démarrer le moteur

1. Dans `deploy/.env`, ajouter `vocaux` aux profils déjà présents, et donner l'adresse du moteur :

   ```sh
   COMPOSE_PROFILES=vocaux
   SYLAS_TRANSCRIPTION_URL=http://transcription:8080
   ```

   S'il y a déjà une ligne `COMPOSE_PROFILES`, la compléter : `COMPOSE_PROFILES=notes,vocaux`.

2. Mettre SYLAS à jour comme d'habitude (`./mettre-a-jour.sh`), ou, si la version est déjà la bonne :

   ```sh
   cd deploy
   docker compose build transcription
   docker compose up -d
   ```

   La première fois, le moteur se compile, puis le modèle se télécharge (547 Mio) et son empreinte est vérifiée.

3. Vérifier :

   ```sh
   docker compose logs transcription-modele   # « Modèle … : prêt. »
   docker compose ps transcription            # « healthy »
   ```

## 2. Vérifier dans SYLAS

- **Réglages › Messages › Transcription des vocaux** : « Réglée », avec le modèle et les nombres.
- Dans une conversation, « Écouter » sur un vocal : le son arrive, puis « Transcription en cours… », puis le texte.

## 3. Mesurer sur cette machine

La CI n'a essayé qu'une voix de synthèse. Elle y mettait environ une minute pour un vocal de 17 secondes. Pour savoir ce que le moteur vaut sur de vraies voix, avec un vocal enregistré sur le Mac :

```sh
cd deploy
docker compose run --rm -T --no-deps worker node --import tsx scripts/measure-transcription.ts < ~/Desktop/essai.m4a
```

La commande affiche le temps et le texte dans le Terminal, sans rien enregistrer. Ne pas coller ce texte dans un chat ou une pull request.

## Changer de modèle

`SYLAS_TRANSCRIPTION_MODEL` dans `deploy/.env`, puis `docker compose up -d` :

| Modèle                         | Téléchargement | Pour                                        |
| ------------------------------ | -------------- | ------------------------------------------- |
| `large-v3-turbo-q5_0` (défaut) | 547 Mio        | Le plus juste                               |
| `medium-q5_0`                  | 514 Mio        | Plus rapide d'un tiers, un peu moins juste  |
| `small-q5_1`                   | 181 Mio        | Une petite machine ; se trompe plus souvent |

Les vocaux déjà transcrits gardent leur texte. L'ancien modèle reste dans `data/transcription` et peut être supprimé.

## Couper

Retirer `vocaux` de `COMPOSE_PROFILES`, vider `SYLAS_TRANSCRIPTION_URL`, puis `docker compose stop transcription` et `docker compose up -d`. Les textes déjà écrits restent.

## En cas de souci

- **« Transcription en cours » qui dure** : `docker compose ps transcription`. Arrêté : `docker compose logs transcription transcription-modele`. Le vocal garde sa place et passe quand le moteur revient.
- **« l'empreinte ne correspond pas »** : le téléchargement est abîmé ou le fichier a changé chez l'éditeur. Relancer `docker compose up -d` ; si cela se répète, ne rien forcer et le signaler.
- **« le moteur ne sait pas lire ce son »** : ce format n'est pas pris en charge ; le vocal reste à écouter.
- **Le moteur s'arrête pendant l'écoute** : Docker manque de mémoire (Docker Desktop › Settings › Resources), ou prendre `small-q5_1`.
- **« Illegal instruction »** dans les journaux, après un déménagement sur une autre machine : l'image est faite pour le processeur qui l'a construite. `docker compose build --no-cache transcription`.

## Mettre le moteur à jour

Changer `WHISPER_COMMIT` dans `deploy/transcription/Dockerfile` (la commande qui liste les versions y est écrite), pousser : le contrôle « Transcription locale des vocaux » de la CI essaie le vrai moteur et le vrai modèle.
