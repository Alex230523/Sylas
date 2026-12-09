# Recherche par le sens (service d'empreintes sur le NAS)

Quand : une fois au lot 7, puis à chaque mise à jour de l'image (rituel mensuel). Décision : [ADR 0032](../decisions/0032-notes-blocs-et-recherche-locale.md).

La recherche « par le sens » trouve une note qui parle du sujet même sans le mot exact (« quand semer les tomates ? » trouve « Calendrier des semis »). Elle demande un petit service sur le NAS, **Text Embeddings Inference** (Hugging Face), qui transforme un texte en vecteur. Il tourne sur le processeur, sans port publié : seuls le web et le worker de SYLAS lui parlent. **Aucun texte de note ne quitte le NAS.**

Sans ce service, tout le reste des notes marche (y compris la recherche par mots) ; l'écran dit seulement que la recherche par le sens n'est pas branchée.

## 1. Démarrer le service

Sur le NAS, dans `deploy/` :

1. Dans `deploy/.env`, ajouter `notes` aux profils, et donner l'adresse du service :

   ```sh
   COMPOSE_PROFILES=documents,finances,photos,notes
   SYLAS_EMBEDDINGS_URL=http://embeddings
   ```

2. Créer le dossier du modèle et démarrer :

   ```sh
   mkdir -p data/embeddings
   docker compose up -d
   ```

   Au premier démarrage, le service télécharge le modèle `intfloat/multilingual-e5-small` (~470 Mo) depuis Hugging Face, puis le garde dans `data/embeddings`. Compter une à deux minutes.

3. Vérifier qu'il répond (depuis le réseau interne de Docker) :

   ```sh
   docker compose logs --tail 20 embeddings   # « Ready » à la fin
   docker compose exec worker node -e "fetch('http://embeddings/health').then(r => console.log(r.status))"   # 200
   ```

## 2. Vérifier dans SYLAS

- **Réglages › Notes** : « Branchée », le modèle, et « Notes indexées » qui monte jusqu'au total (le worker en traite 20 toutes les deux minutes).
- **Notes** : le choix « Par le sens » est actif ; une question en français ou en anglais donne les notes proches, avec un pourcentage.

## Mémoire et disque

Environ **1 Go de RAM** quand il tourne, ~500 Mo de disque pour le modèle. Les vecteurs sont dans PostgreSQL (`note_chunks`), donc dans les sauvegardes, avec leur index pgvector (migration 0030 : une base sauvegardée se restaure donc sur une image qui a pgvector, comme celle du NAS) ; le dossier `data/embeddings` n'a pas besoin d'être sauvegardé (le modèle se retélécharge).

## Mise à jour

Dependabot propose la nouvelle image (`ghcr.io/huggingface/text-embeddings-inference:cpu-…`) avec les autres. **Ne pas changer de modèle** sans raison : un autre modèle donne d'autres vecteurs, et le worker recalcule alors toutes les notes (c'est automatique, mais long sur un NAS). Un modèle qui ne fait pas 384 dimensions perd aussi l'index pgvector (la recherche compare alors tous les morceaux) ; il faudrait une migration pour un index à sa taille. Le modèle est écrit à deux endroits qui vont ensemble : `command` du service dans `deploy/compose.yaml` et la valeur par défaut de `SYLAS_EMBEDDINGS_MODEL` (`src/lib/env.ts`) ; `tests/unit/deploy-images.test.ts` vérifie qu'ils sont égaux.

## Couper

Retirer `notes` de `COMPOSE_PROFILES`, vider `SYLAS_EMBEDDINGS_URL`, puis `docker compose up -d`. Les vecteurs déjà calculés restent en base, inutilisés.

## En cas de souci

- **« service d'empreintes injoignable »** dans les journaux du worker : le service est arrêté ou encore en train de télécharger le modèle (`docker compose logs embeddings`).
- **Téléchargement impossible** (NAS sans Internet) : copier le dossier du modèle depuis une autre machine dans `data/embeddings`, puis redémarrer.
- **Résultats étranges** : vérifier dans Réglages › Notes que toutes les notes sont indexées ; une note toute neuve attend le passage suivant (deux minutes).
