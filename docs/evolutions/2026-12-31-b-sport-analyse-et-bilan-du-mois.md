# Sport : le bilan du mois, et un conseil par IA qui lit le cardio et les notes

- **Date** : 31 décembre 2026
- **Branche** : `claude/sport-analyse`, partie de `main` à `40a59056`
- **Demande d'Alex** : une analyse écrite par Claude qui tient compte de ses notes de séance et de son cardio ; un bilan du mois dans l'Aperçu. Cinquième lot de la refonte des écrans Sport. Décision : [ADR 0082](../decisions/0082-conseil-sport-cardio-notes-bilan-du-mois.md).

## Ce qui change

- **Bilan du mois dans l'Aperçu de Sport** : séances, jours actifs, temps, salle, course, plus longue sortie, chacun avec son écart face au mois d'avant sur le même nombre de jours. Les trois premiers jours d'un mois, c'est le bilan du mois qui vient de finir. Calculé par SYLAS, toujours affiché, IA ou non.
- **Le conseil par IA lit plus** (quand « Sport et forme » est coché) : le cardio moyen et maximal de chaque séance récente, le ressenti, la note raccourcie, et les chiffres du mois. Il écrit en plus un bilan du mois, affiché sous les chiffres.
- **Un conseil qui date le dit** : « 2 séances faites depuis : il ne les connaît pas encore ».
- Le libellé de la catégorie dans Réglages › IA dit ce qui part.

## Ce qui ne change pas

- Éteint par défaut, à la demande seulement, sans outil, réponse validée et chiffrée (ADR 0079).
- Rien de Strava, aucune trace, aucun lieu.

## Reste à faire

- Rien sur la page Plan : le bloc unique « Conseil de la semaine » de #358 y montre l'avis de l'IA ; un second bloc ferait doublon.
- Écrire l'analyse seule après chaque séance : à décider par Alex (coût).

## Comment c'est fait

- Aucune migration.
- Pur : `src/domains/sport/month-summary.ts`. Faits : `adviceFacts` (`ai-advice.ts`), prompt et révision des faits `faits-2` (`src/ai/prompts/sport-advice.ts`). `readAdvice` compte les séances faites ou saisies depuis le conseil.
- Interface : `src/components/sport/month-summary.tsx`, `AiMonthText` (`ai-advice.tsx`), page `sport/page.tsx`.

## Tests

- Unitaires : `tests/unit/sport-bilan-mois.test.ts` (5).
- Intégration : `tests/integration/conseil-sport-ia.integration.ts` (un cas de plus : ce qui part, la note reste une donnée, le bilan gardé, le conseil qui date).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, parcours « conseil sport par IA » (bilan du mois).
