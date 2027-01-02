# Immich : préparer le passage à la version 4

- **Date** : 1er janvier 2027
- **Branche** : `claude/immich-v4`. La pull request #379 de Dependabot, fusionnée le même soir, a déjà mis la version 4 sur `main` ; celle-ci apporte le reste
- **Demande d'Alex** : préparer cette mise à jour étape par étape, parce qu'elle touche ses vraies photos.

## Ce qui change

- Le dossier `/cache` que la version 4 conseille (`data/immich/cache`, jamais sauvegardé). La base ne change pas : elle a déjà le minimum exigé (VectorChord 0.4).
- Pas à pas : [immich-version-4.md](../runbooks/immich-version-4.md) (vérifier, sauvegarder, copier, mettre à jour, contrôler, revenir en arrière).
- Répétition dans la CI (« Mise à jour d'Immich et retour en arrière ») : un Immich 3 jetable avec une photo, passé en version 4, puis remis en version 3 avec les commandes du pas à pas. `scripts/rehearse-immich.ts` relit la photo avec le vrai client de SYLAS à chaque étape.
- Deux documents disaient PostgreSQL 14 pour la base d'Immich ; l'image est en 16.

## Ce que la répétition ne prouve pas

Elle a une seule photo, et pas l'IA (visages, recherche). Elle ne dit rien de la durée sur la vraie photothèque ni de l'app iPhone.

## Reste à faire

PostgreSQL 19 pour la base d'Immich, à part, quand la version 4 aura tourné sans souci : Immich annonce que les versions avant 18 seront dépréciées dans sa version 5.
