# 2026-12-23 — G — Style Givre, lot 2C : tâches en pleine largeur, pas et poids idéal

Fin de la page Aujourd'hui en style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)), d'après la maquette
validée par Alex et ses deux réponses du 23 décembre (pas et poids dans la ligne sport : oui).

## Ce qui change pour Alex

- **Tâches en pleine largeur**, sous « À traiter », plus dans la colonne de droite. Sur ordinateur, « En retard »,
  « Aujourd'hui » et « En attente d'une réponse » sont côte à côte.
- **Un « + » discret** en haut du bloc Tâches : il déplie la saisie rapide. La tâche va directement dans
  « À faire » (la barre de capture, elle, range toujours dans « À trier »).
- **Pas d'hier et poids dans « Sport, cette semaine »**, à côté de Salle et Course, quand la zone santé est ouverte.
  Les pas se jugent par rapport à ton habitude (la moyenne des sept jours d'avant) : il n'existe pas d'objectif
  de pas. Zone fermée, la ligne ne montre que Salle et Course, et rien d'autre ne part au navigateur.
- **Poids idéal** : un champ de la fiche santé (Santé › Dossier). Il s'affiche sous le poids, avec l'écart ;
  à l'idéal, la tuile prend le contour vert.

## Technique

- `src/domains/health/dossier.ts` : `idealWeightKg` (20 à 300 kg) dans la fiche, donc chiffré avec elle
  (`health:profile:data`). **Aucune migration** : la fiche est un JSON chiffré, un champ absent vaut `null`.
- `src/lib/health-tiles.ts` : `sportWeekHealth(steps, weight, today, idealWeightKg)`.
- `src/components/today/sport-week-health.tsx` : composant client, qui retire les deux tuiles à l'heure où la zone
  se referme (comme `HealthGrid`).
- `src/app/(owner)/page.tsx` : la fiche n'est lue qu'après le contrôle serveur de la reconfirmation, dans le même
  bloc que les mesures ; le bloc Tâches passe dans la colonne principale.
- « À traiter » en un seul bloc existe déjà depuis l'étape 10B (`TodoCard`) : rien à refaire.

## Tests

- `tests/unit/sport-week-health.test.ts`, `tests/integration/sante-dossier.integration.ts` (poids idéal chiffré,
  valeur absurde refusée).
- `tests/e2e/lot-14b.spec.ts` : plan 11 (pleine largeur, groupes côte à côte, « + » qui range dans « À faire ») ;
  plan 12 (poids idéal absent du HTML zone fermée, visible zone ouverte, retiré à l'expiration).
