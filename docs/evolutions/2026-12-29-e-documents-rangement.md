# Documents : lecture poussée, rangement par projet et sous-dossier

- **Date** : 29 décembre 2026
- **Branche** : `claude/documents-rangement`, partie de `main` à `3fe70424`
- **Demandes d'Alex** : « Si j'ajoute des docs, est-ce que Claude les lit, essaie de tirer un max d'info et me propose de les ajouter et de mettre à jour là où il faut avant de trier le doc dans les dossiers ? » et « que le tri se fasse dans des dossiers, par projet, et que Claude les trie lui-même dans des sous-dossiers, et qu'il puisse aller chercher la documentation dès qu'il en a besoin ». Réponse à la question posée : « proposer, je valide ».
- **Décision** : [ADR 0052](../decisions/0052-documents-lus-par-claude.md), mise à jour du 29/12/2026.

## Ce qui change

- **Sous-dossier** : chaque document a un projet (déjà là) et, maintenant, un sous-dossier. Champ « Sous-dossier » sur la fiche, avec les noms existants proposés.
- **Arborescence** sur la liste : panneau « Dossiers », un projet par bloc repliable, ses sous-dossiers et leurs nombres ; « Sans projet » et « Sans sous-dossier » montrent ce qui reste à ranger.
- **Lecture v2** : Claude rend jusqu'à 30 faits, et propose une catégorie, un projet, un sous-dossier et les personnes citées. Sur la fiche : « Catégorie lue … Appliquer », « Rangement proposé : Projet › Sous-dossier … Ranger ici », « Personnes citées … Ajouter aux contacts ».
- **Personnes citées** : « Ajouter aux contacts » crée la fiche (hors iCloud, sauf case cochée) ou retrouve celle qui a déjà cette adresse, et la relie au document.
- **Assistant** : il retrouve un document par son projet ou son sous-dossier, et dit où il est rangé.

## Ce qui ne change pas

- Rien n'est rangé, créé ni modifié sans un clic d'Alex.
- Les papiers d'identité et de santé ne sont jamais lus ; un scan sans texte non plus.
- Un document déjà lu garde sa lecture : « Relire » donne la lecture v2.

## Tests

- Unitaire : `tests/unit/documents-rangement.test.ts` (11).
- Intégration : `tests/integration/documents-rangement.integration.ts` (15), fausse API Claude.
- Bout en bout : le parcours « Déposer » de `tests/e2e/lot-03.spec.ts` continue jusqu'au rangement, à la personne citée et à l'arborescence, axe compris.

## Limites

- Claude ne propose pas de mise à jour des Finances, de la Santé ni de l'Agenda à partir d'un document : seulement des tâches, le rangement et des contacts. Un montant lu reste un fait de la fiche.
- Le sous-dossier est à un seul niveau.
- Un document de Paperless se range par projet et sous-dossier dans SYLAS, mais Claude ne lit que les PDF du coffre.
- Les documents déjà là ne sont pas relus ni rangés d'office : chaque lecture coûte (moins d'un centime pour quelques pages).
