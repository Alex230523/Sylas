# Traduction des messages (traducteur local)

Quand : une fois. Décision : [ADR 0067](../decisions/0067-traduction-locale-des-messages.md).

SYLAS lit en français les messages écrits en néerlandais, en anglais ou en allemand, avec le moteur de Firefox, sur sa propre machine. **Rien n'en sort** : le conteneur qui traduit n'a pas Internet. Sans lui, tout le reste marche ; il n'y a simplement pas de bouton « Traduire ».

Il faut : environ 600 Mo de disque, et 700 Mo de mémoire pendant une traduction (rendus cinq minutes après).

## 1. Démarrer le traducteur

1. Dans `deploy/.env`, ajouter `traduction` aux profils déjà présents, et donner son adresse :

   ```sh
   COMPOSE_PROFILES=traduction
   SYLAS_TRANSLATION_URL=http://traduction:8080
   ```

   S'il y a déjà une ligne `COMPOSE_PROFILES`, la compléter : `COMPOSE_PROFILES=vocaux,traduction`.

2. Mettre SYLAS à jour comme d'habitude (`./mettre-a-jour.sh`), ou, si la version est déjà la bonne :

   ```sh
   cd deploy
   docker compose build traduction
   docker compose up -d
   ```

3. Vérifier :

   ```sh
   docker compose logs traduction-modeles   # « Modèles de traduction : prêts. »
   docker compose ps traduction             # « healthy »
   ```

## 2. Vérifier dans SYLAS

- **Réglages › Messages › Traduction › « Essayer le traducteur »** : une phrase inventée revient en français, avec son temps.
- Dans une conversation : « ⋯ » sur un message, puis « Traduire » ; ou « Traduire ce fil » en haut.

## Couper

Retirer `traduction` de `COMPOSE_PROFILES`, vider `SYLAS_TRANSLATION_URL`, puis `docker compose stop traduction` et `docker compose up -d`. Il n'y a rien à effacer dans SYLAS : aucune traduction n'est gardée. Les modèles restent dans `data/traduction` et peuvent être supprimés.

## En cas de souci

- **« Le traducteur local ne répond pas »** : `docker compose ps traduction`. Arrêté : `docker compose logs traduction traduction-modeles`.
- **« l'empreinte ne correspond pas »** : le téléchargement est abîmé, ou Mozilla a changé le fichier. Relancer `docker compose up -d` ; si cela se répète, ne rien forcer et le signaler.
- **« Le traducteur n'a pas réussi à traduire ce texte »** à chaque fois : Docker manque de mémoire (Docker Desktop › Settings › Resources).

## Mettre à jour les modèles

Prendre le dossier et les empreintes dans les deux adresses écrites en tête de `deploy/traduction/modeles.mjs`, puis pousser : le contrôle « Traduction locale des messages » de la CI essaie le vrai moteur et les vrais modèles, dans tous les sens.
