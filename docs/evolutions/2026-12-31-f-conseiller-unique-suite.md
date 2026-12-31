# 31 décembre 2026 (f) — Un seul conseiller sport : déplacer et annuler par l'IA, la semaine proposée dans Plan, une seule charge en salle

Suite de la note (c) du même jour (maquette « À valider · Un seul conseiller sport », validée par Alex). Les trois étapes qui restaient.

## Étape 2 — l'IA propose de déplacer ou d'annuler une séance déjà prévue

- Les séances prévues partent sous une référence courte (`p1`, `p2`…), jamais sous leur identifiant. La réponse porte une liste « changes » : `move` (vers un jour de la fenêtre sans séance) ou `cancel`. Trois au plus, une par séance. Prompt `conseil-sport-v3`.
- Séance inconnue, visée deux fois, jour hors fenêtre, déjà pris ou inchangé : écarté à la validation.
- La proposition s'affiche dans « Conseil de la semaine » (Sport › Plan) avec « Accepter » / « Refuser ». Elle ne vaut que si la séance est toujours prévue au jour où l'IA l'a vue. Annuler ne retire que cette séance, pas le reste de sa série.

## Étape 3 — la page « Conseils » est dans Plan

- La semaine entière proposée par les règles (plan unique 44 : proposer, modifier, vérifier, inscrire) est un bloc « Proposition pour la semaine » de Sport › Plan, pour la semaine affichée. « Pourquoi » reste à côté.
- `/sport/conseils` renvoie à `/sport/plan#proposition` en gardant la semaine et les filtres. L'onglet « Conseils » disparaît ; les liens (Aperçu, ⌘K) suivent.
- Le bloc « Déjà prévu cette semaine » n'est pas repris : la grille de la semaine le montre.
- Le texte « aucune voie IA n'est conforme » est retiré : il n'était plus vrai depuis l'ADR 0079.

## Étape 4 — une seule charge par exercice en salle

- **Salle › « Prochaine séance »** : pour la séance qui vient dans la rotation, une charge par exercice, celle de la règle de progression validée par Alex, avec sa raison. Bouton « Appliquer ces charges » : elles s'écrivent dans la séance type (les séances déjà faites gardent leur instantané) et vont à l'historique.
- L'IA ne donne plus de second chiffre : son prompt lui demande un commentaire sans charge, affiché sous l'exercice ; le tableau « Prochaine séance proposée » du bloc de l'IA est retiré.
- La forme du jour n'entre pas dans ce calcul : elle allège une séance un jour donné, appliquer change la séance type.

## Technique

- `src/ai/prompts/sport-advice.ts` (v3), `src/domains/sport/ai-advice.ts` (`ChangeLine`, `plannedRefs`), `advisor.ts` (lignes `move` et `cancel` de l'IA).
- `src/domains/sport/routine-loads.ts` (`routineLoads`, `applyRoutineLoads`), action `sport.routine.apply_loads` (interdite aux agents), route `POST /api/sport/seances-types/:id/charges`, composant `routine-loads.tsx`.
- `src/components/sport/coach-panels.tsx` (repris de l'ancienne page), `src/app/(owner)/sport/conseils/page.tsx` (redirection).
- Ni migration ni dépendance.

## Limites

- Jamais essayé avec le vrai Claude : on ne sait pas encore s'il propose des changements utiles, ni s'il respecte « sans chiffre de charge ».
- Si une règle et l'IA visent le même jour, accepter les deux est refusé au moment d'inscrire.

## Vérifié

- Intégration : `tests/integration/conseil-sport-ia.integration.ts` (déplacer, annuler, écartés, historique), `tests/integration/sport-conseiller-unique.integration.ts` (charges).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (plan 44 dans Plan, redirection).
