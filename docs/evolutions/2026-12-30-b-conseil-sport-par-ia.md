# 30 décembre 2026 (b) — Conseil sport par IA, étapes 1 et 2 : un avis à la demande, une semaine proposée, éteint par défaut

Demande d'Alex (28 et 29/12) : un conseiller qui analyse ses séances et adapte la suite, écrit par une IA (Claude), avec ses séances, séries, objectifs, forme du jour et mesures de santé. Maquette validée : « Conseiller par IA, version 2 ». Décision : [ADR 0079](../decisions/0079-conseil-sport-par-ia.md).

## Ce qui est livré

- **Rien ne part par défaut.** L'Aperçu de Sport montre un bloc « Conseil par IA — pas activé » qui dit comment l'activer : cocher « Sport et forme » pour un fournisseur dans Réglages › IA.
- **« Demander un conseil »** (une fois la case cochée) : SYLAS envoie les faits des quatre dernières semaines et affiche l'avis :
  - **Aperçu** : l'avis sur la semaine et le bilan des quatre dernières semaines ;
  - **Salle** : le bilan de la dernière séance et, exercice par exercice, la prochaine séance proposée avec sa raison ;
  - **Course** : où tu en es par rapport à l'objectif et les prochaines sorties proposées.
- **« Ta semaine, proposée »** (Aperçu) : les séances que l'IA suggère d'ajouter d'ici dimanche (le week-end : pour la semaine suivante), prises dans tes séances types et tes modèles de sortie, une par jour au plus, jamais un jour qui a déjà une séance prévue. SYLAS met l'heure : ton heure habituelle, décalée s'il y a un rendez-vous. Tu coches, puis « Inscrire » : la séance entre dans le plan et l'agenda, comme si tu l'avais planifiée. Un jour sans créneau libre le dit et ne se coche pas.
- Chaque bloc est daté, signé « écrit par l'IA », avec « Actualiser » ; « Effacer ce conseil » le retire.
- **Ce qui part** : séances (jour, sport, durée, distance, allure, nom de la séance type), totaux par semaine, jours d'entraînement, séances prévues, objectifs de course, forme du jour, sommeil des sept nuits (moyenne, nuits courtes), séries de la dernière séance de salle et de la fois d'avant. le nom et la durée de tes séances types et modèles de sortie. **Jamais** : le cache Strava, les traces, les notes, la fréquence cardiaque, le reste de la zone santé, **ni ton agenda** (l'heure est choisie par SYLAS, sur place).

## Ce qui reste (étapes suivantes)

Par rapport à la maquette :

- le bandeau « Nouveau : course de ce matin » (conseil écrit seul après une séance) — demande un plafond de dépense propre ;
- dans « Ta semaine », **changer ou annuler une séance déjà prévue** (la maquette montre « Changé ») : l'IA ne propose que des ajouts ;
- « Appliquer la séance » de salle (charges proposées) : le tableau reste un texte, les charges de la séance type ne changent pas ;
- les pastilles chiffrées (« 3 / 4 séances », « + 6 % ») et le graphique des quatre semaines ;
- la proposition « Ajouter au Hall of Fame » quand l'objectif est réussi.

## Technique

- Catégorie de données `sante` et usage `conseil-sport` (`src/ai/policy.ts`, `src/ai/models.ts`) ; prompt `src/ai/prompts/sport-advice.ts` ; cœur `src/domains/sport/ai-advice.ts` ; routes `POST`/`DELETE /api/sport/conseil-ia` (six demandes par heure) et `POST /api/sport/conseil-ia/semaine` (inscrire les séances cochées ; aucun appel à l'IA).
- Migration `202612300021_conseil_sport_ia` : la contrainte des catégories accepte `sante` (sans la donner à personne) ; table `sport_ai_advice` (une ligne, conseil chiffré).
- Aucune dépendance nouvelle.

## Vérifié

- Intégration : `tests/integration/conseil-sport-ia.integration.ts` (refus sans appel par défaut, faits sans Strava, réponse filtrée, chiffrement, effacement).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, « conseil sport par IA… ».
- Non vérifié avec le vrai Claude : la qualité de l'avis se jugera sur les données d'Alex.
