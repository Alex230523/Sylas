# 31 décembre 2026 (c) — Un seul conseiller sport : le conseil de la semaine et son historique

Demande d'Alex : « check qu'il n'y a pas des conseillers doublons, que chaque conseiller soit lié, et qu'il y ait un historique de toutes les discussions ». Maquette « À valider · Un seul conseiller sport », validée le 31/12 ; « alléger » et « décaler » restent tous les deux (sa réponse).

## Le constat

Cinq conseillers vivaient côte à côte : forme du jour, conseils de la semaine (règles, Sport › Plan), page « Conseils » (semaine proposée par règles, plan 44), charge par exercice (règle), conseil par IA (Aperçu, Salle, Course). Les règles et l'IA proposaient chacune leur semaine, à deux endroits, sans se connaître ; rien n'était gardé de ce qui avait été dit.

## Cette étape (première de quatre)

- **Sport › Plan : un seul bloc « Conseil de la semaine ».** Le texte d'ensemble de l'IA, s'il y en a un, puis les propositions, d'où qu'elles viennent : « Déplacer » (règle de SYLAS), « Ajouter » (séance proposée par l'IA). Chacune a « Accepter » et « Refuser » ; « Tout accepter » quand il y en a plusieurs. Rien ne bouge sans clic.
- **Refusée, une proposition ne revient pas** (tant que la séance reste à ce jour).
- **Aperçu** : le bloc de l'IA ne propose plus d'inscrire des séances de son côté ; il renvoie au conseil de la semaine.
- **Historique** (`/sport/plan/historique`) : chaque avis écrit par l'IA (semaine, salle, course) et chaque proposition acceptée ou refusée, du plus récent au plus ancien, filtrable par sujet. Un conseil s'efface, ou tout l'historique.
- **Forme basse** : le texte dit « décale…, ou fais sa version allégée ».

## Ce qui reste (étapes suivantes, mêmes maquettes)

1. L'IA propose aussi de déplacer ou d'annuler une séance déjà prévue (aujourd'hui : seulement en ajouter).
2. La page « Conseils » (plan 44) fusionnée dans Plan.
3. Salle : une seule charge par exercice et le bouton pour l'appliquer.

## Écart avec la maquette

Une proposition de règle qu'Alex laisse sans y toucher n'est pas écrite à l'historique : la noter demanderait d'écrire en base à chaque affichage de la page. L'historique contient ce qui a été dit par l'IA et ce qui a été décidé.

## Technique

- Table `sport_advice_log` (migration `202612311324_sport_conseils_historique`) : texte chiffré, clé unique par conseil.
- `src/domains/sport/advice-log.ts` (historique), `src/domains/sport/advisor.ts` (`weekAdvisor`, `decideWeekAdvice` : le navigateur n'envoie que des clés, tout est relu côté serveur, tout ou rien).
- Actions `sport.advice.decide` et `sport.advice.forget`, **interdites aux agents**. Routes `POST /api/sport/conseils/decision`, `DELETE /api/sport/conseils/historique`.
- Événement `sport.advice_decided` (source, genre, décision : jamais la séance). Audit `sport.advice_history_cleared`.
- Retirés : la liste des conseils de règle de `week-plan.tsx`, « Ta semaine, proposée » du bloc de l'IA et sa route `POST /api/sport/conseil-ia/semaine`.

## Vérifié

- Intégration : `tests/integration/sport-conseiller-unique.integration.ts`.
- Bout en bout : `tests/e2e/lot-05.spec.ts` (proposition de l'IA acceptée dans Plan, historique, filtre, effacement).
