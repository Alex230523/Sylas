# Cockpit

| Lot                | Difficulté | Urgence | État                              | Identifiant |
| ------------------ | ---------- | ------- | --------------------------------- | ----------- |
| 1, puis chaque lot | 2/5        | 5/5     | Livré, en recette (lots 01 et 02) | `cockpit`   |

L'écran d'accueil façon salle de contrôle : 12 à 16 widgets visibles d'un coup sur grand écran, en colonne sur iPhone (les plus urgents en haut).

## Fonctionnalités

- Agenda du jour et de la semaine. — **Livré** (lot 1).
- Trois priorités du jour. — **Livré** (lot 1 : les trois tâches actives les plus urgentes).
- Capture rapide. — **Livré** (lot 1 : une phrase devient une tâche « à trier »).
- Mails à traiter. — **Livré** (lot 2 : les quatre plus urgents, et les colis attendus).
- Prises du jour (santé).
- Séance prévue (sport).
- Météo. — **Livré** (lot 2 : Open-Meteo, dans le panneau du briefing).
- Briefing du matin, propositions à valider, méga hub. — **Livré** (lot 2).
- Objectifs.
- Citation du jour.
- Hall of Fame tout en bas.
- Orbe SYLAS (état de l'assistant). — **Livré** (lot 2 : l'orbe du chat suit l'écoute, la réflexion et la parole).

## Données et connecteurs

Tous les modules.

## Automatisations

| Automatisation    | Déclencheur → résultat                                                                                      | Lot | État                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------- | --- | ----------------------------------------------- |
| Briefing du matin | 6 h 30 → notification et cockpit : agenda, 3 priorités, mails urgents, prises du jour, séance prévue, météo | 2   | Livré (prises du jour : lot 3 ; séance : lot 5) |

## Liens avec les autres modules

Lit tous les modules ; ne stocke rien en propre (sauf la mise en page des widgets).

## Notes

La version 0 livrée au lot 00 n'affiche que des données réelles du socle : santé du système, notifications, journal, contextes, sécurité, feuille de route, connecteurs. Le lot 1 ajoute en tête « Aujourd'hui » (événements du jour), « Trois priorités », « Capture rapide » et « Semaine » (sept jours, couleurs des contextes) ; chaque widget disparaît si son module est coupé. Le lot 2 ajoute « Briefing du matin » (avec la météo et « Écouter »), « À valider » (propositions de l'IA), « Mails à traiter », « Colis » et « Méga hub ». Le lot 5 ajoute « Sport » (séance du jour, version allégée, arrivée à confirmer) et « Journal du jour » (habitudes à cocher, journal écrit ou à écrire) ; le panneau des événements de SYLAS s'appelle « Événements » et mène à Réglages › Journaux. Toujours aucune donnée inventée : un widget vide le dit.

## Points ouverts

- Retours d'Alex sur la maquette grand écran avant la version iPhone.

## Contrat du module

- **Tables** : aucune (le cockpit lit les autres modules par leurs fonctions publiques).
- **Écran** : `/` (`src/app/(owner)/page.tsx`), 12 colonnes sur grand écran, une colonne sur iPhone.
- **Tests** : parcours E2E (cockpit après l'installation ; cockpit du lot 2 avec briefing, météo, mails, colis et méga hub ; axe WCAG 2.2 AA), captures d'écran avec `SYLAS_E2E_CAPTURES`.
- **Recette** : [VERIFICATION-01.md](../recette/VERIFICATION-01.md), [VERIFICATION-02.md](../recette/VERIFICATION-02.md).
