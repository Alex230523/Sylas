# 30 décembre 2026 (b) — Conseil sport par IA, étape 1 : un avis à la demande, éteint par défaut

Demande d'Alex (28 et 29/12) : un conseiller qui analyse ses séances et adapte la suite, écrit par une IA (Claude), avec ses séances, séries, objectifs, forme du jour et mesures de santé. Maquette validée : « Conseiller par IA, version 2 ». Décision : [ADR 0079](../decisions/0079-conseil-sport-par-ia.md).

## Ce qui est livré

- **Rien ne part par défaut.** L'Aperçu de Sport montre un bloc « Conseil par IA — pas activé » qui dit comment l'activer : cocher « Sport et forme » pour un fournisseur dans Réglages › IA.
- **« Demander un conseil »** (une fois la case cochée) : SYLAS envoie les faits des quatre dernières semaines et affiche l'avis :
  - **Aperçu** : l'avis sur la semaine et le bilan des quatre dernières semaines ;
  - **Salle** : le bilan de la dernière séance et, exercice par exercice, la prochaine séance proposée avec sa raison ;
  - **Course** : où tu en es par rapport à l'objectif et les prochaines sorties proposées.
- Chaque bloc est daté, signé « écrit par l'IA », avec « Actualiser » ; « Effacer ce conseil » le retire.
- **Ce qui part** : séances (jour, sport, durée, distance, allure, nom de la séance type), totaux par semaine, jours d'entraînement, séances prévues, objectifs de course, forme du jour, sommeil des sept nuits (moyenne, nuits courtes), séries de la dernière séance de salle et de la fois d'avant. **Jamais** : le cache Strava, les traces, les notes, la fréquence cardiaque, le reste de la zone santé.

## Ce qui reste (étapes suivantes)

Par rapport à la maquette :

- le bandeau « Nouveau : course de ce matin » (conseil écrit seul après une séance) — demande un plafond de dépense propre ;
- « Ta semaine, adaptée » avec « Appliquer la séance et les 3 changements » — le conseil est pour l'instant un texte, rien ne s'inscrit ;
- les pastilles chiffrées (« 3 / 4 séances », « + 6 % ») et le graphique des quatre semaines ;
- la proposition « Ajouter au Hall of Fame » quand l'objectif est réussi.

## Technique

- Catégorie de données `sante` et usage `conseil-sport` (`src/ai/policy.ts`, `src/ai/models.ts`) ; prompt `src/ai/prompts/sport-advice.ts` ; cœur `src/domains/sport/ai-advice.ts` ; route `POST`/`DELETE /api/sport/conseil-ia` (six demandes par heure).
- Migration `202612300021_conseil_sport_ia` : la contrainte des catégories accepte `sante` (sans la donner à personne) ; table `sport_ai_advice` (une ligne, conseil chiffré).
- Aucune dépendance nouvelle.

## Vérifié

- Intégration : `tests/integration/conseil-sport-ia.integration.ts` (refus sans appel par défaut, faits sans Strava, réponse filtrée, chiffrement, effacement).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, « conseil sport par IA… ».
- Non vérifié avec le vrai Claude : la qualité de l'avis se jugera sur les données d'Alex.
