# Sport : le conseil par IA se réécrit seul après chaque séance

- **Date** : 31 décembre 2026
- **Branche** : `claude/conseil-apres-seance`, partie de `main` à `72a0620e`, `main` à `19864e67` fusionné dedans
- **Demande d'Alex** : « oui mais garde historique et pas de plafond, juste après chaque séance ». Décision : [ADR 0083](../decisions/0083-conseil-sport-reecrit-apres-chaque-seance.md).

## Ce qui change

- Une nouvelle règle dans Automatisations, **« Conseil réécrit après chaque séance »**, allumée par défaut : quand une séance récente arrive (montre, salle confirmée, saisie, fichier), le conseil par IA se réécrit.
- Elle ne fait rien tant que « Sport et forme » n'est pas coché dans Réglages › IA.
- Pas de plafond propre. Une séance de plus de trois jours ne réécrit rien ; plusieurs séances d'un coup, une seule réécriture. Le budget général de l'IA reste la limite.

## Historique

L'historique des conseils vient de #358 (« un seul conseiller », table `sport_advice_log`) : chaque conseil écrit y est gardé, qu'il vienne du bouton ou de cette règle. #358 est fusionnée : l'historique est là dès le premier conseil réécrit seul (`/sport/plan/historique`), et un test le vérifie.

## Comment c'est fait

- Aucune migration. `adviceAfterWorkout` (`src/automations/sport-reminders.ts`), règle `conseil-apres-seance` (`catalog.ts`, `builtin.ts`).

## Tests

- Intégration : `tests/integration/conseil-apres-seance.integration.ts` (6), contre le faux serveur Claude.
