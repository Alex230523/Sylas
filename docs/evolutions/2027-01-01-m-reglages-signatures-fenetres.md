# Réglages, étape 6 (suite) : les signatures s'écrivent dans une fenêtre

Date : 01/01/2027. Branche : `claude/reglages-signatures-fenetres`. Contient déjà la PR #410 (boîtes branchées). Règle 8 des Réglages.

## Ce qui change dans Réglages › Mails › Signatures

- Chaque signature tient sur une ligne : son nom (« Complète », « Courte », « Complète — Projet »), ses deux premières lignes, « avec logo » s'il y en a un, ou « Pas encore écrite ».
- Le bouton de la ligne (« Écrire » ou « Modifier ») ouvre l'éditeur et le logo dans une fenêtre. Avant, deux éditeurs restaient ouverts sous chaque boîte.
- « Ajouter une signature de projet » ouvre une fenêtre où l'on choisit le projet et le genre, puis où l'on écrit.
- La fenêtre se ferme quand l'enregistrement ou la suppression a réussi ; la confirmation s'affiche sur la ligne.
- Échap dans le panneau « Ajouter un lien » ne ferme que ce panneau : la fenêtre et ce qu'on y a écrit restent (`LinkPanel`, `src/components/mail/composer/format-bar.tsx`).

Même éditeur, même logo, mêmes routes : aucune fonctionnalité retirée, aucune migration.

## Déjà conforme, donc non touché

« Mon style personnel » ouvrait déjà ses fenêtres (« Relever mon style », « Corriger mon style »).

## Vérifié

- `npm run check`.
- Bout en bout en local : `v7-mails-reponses` et `v7-mails-style` (32 réussis) — écrire, mettre en gras, poser un lien, déposer un logo, le reprendre dans la courte, relire après rechargement, le tout par les fenêtres ; sur téléphone en sombre, la ligne puis la fenêtre, sans débordement, accessibilité contrôlée.

## Limite connue

Un clic sur le fond ferme la fenêtre, comme toutes les fenêtres de SYLAS : une signature en cours d'écriture et non enregistrée est alors perdue.

## Reste, pour Mails

Règles de classement, expéditeurs reliés, expéditeurs bloqués : à regarder bloc par bloc. Puis les autres pages de réglage.
