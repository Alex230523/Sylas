# Homestead

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 7   | 3/5        | 2/5     | Livré, en recette (lot 07) | `homestead` |

Le projet d'autonomie : lieux, systèmes, phases et budget.

## Fonctionnalités

- Lieux × systèmes d'autonomie (eau, énergie, nourriture, déchets) × phases × budget. — **Livré** ([ADR 0033](../decisions/0033-homestead.md)) : espaces avec zones (dont les quatre systèmes), état, priorité, phase et budget ; éléments à prévoir (coût, état, adresse) rattachés à un ou plusieurs espaces ; vue zones × budget × dépensé.
- Financement relié aux finances. — **Livré** : les dépenses d'Actual (lot 4) se relient à un espace ; SYLAS propose celles des 90 derniers jours.
- Recherche de terrain notée sur les critères d'Alex. — **Livré** : critères (prix maximum, surface minimum), annonces notées sur 100 (prix, surface, puis isolement, accès et climat notés par Alex), triées (nouvelle, à visiter, favorite, écartée).
- Calendrier potager. — **Livré** : plantes avec leurs mois de semis, plantation et récolte ; tableau des douze mois ; une tâche par geste chaque mois.
- Dossier de transmission. — **Livré** : page imprimable (espaces par phase, éléments, plantes, notes de catégorie « Homestead »).

## Données et connecteurs

Import Notion : « Rooms - Homestead » (espaces), « Catégories élément » (éléments), « Plantes et arbre » (plantes), avec leurs relations (`npm run import:notion -- --espaces … --elements … --plantes …`). Finances (transactions d'Actual), Mails (alertes des sites immobiliers).

## Automatisations

| Automatisation      | Déclencheur → résultat                                                                                                                    | Lot | État  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| Annonces de terrain | Alertes mail des sites immobiliers → annonces extraites et notées sur les critères (surface, prix, isolement, accès, risques climatiques) | 7   | Livré |
| Calendrier potager  | Plantes de la base → rappels de semis, plantation et récolte                                                                              | 7   | Livré |

Les alertes sont lues par Claude Haiku **sans outil**, seulement si l'expéditeur appartient aux sites choisis (Homestead › Terrains). Le potager ne demande rien à Claude.

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `homestead_item` (espace ou élément, `metadata.sub`), `plant` (Plante), `land_listing` (Annonce de terrain).

## Liens avec les autres modules

Finances (dépenses reliées), Tâches (rappels du potager), Mails (alertes), Notes (dossier de transmission, [[mentions]]), Cockpit (potager du mois, terrains à regarder).

## Points ouverts

- Pas de carte des terrains : la commune suffit pour trier ; la carte des voyages (lot 6) pourra les montrer plus tard.
- Lecture des pages d'annonce (au-delà de l'alerte) : non, les sites l'interdisent souvent.

## Contrat du module

Détail technique : [src/domains/homestead/README.md](../../src/domains/homestead/README.md).

- **Tables** (migration 0023) : `homestead_spaces`, `homestead_elements`, `homestead_element_spaces`, `plants`, `garden_reminders`, `land_criteria`, `land_listings`, `land_extractions`.
- **Événements émis** : `homestead.space_changed`, `homestead.garden_reminded`, `homestead.listing_added`, `homestead.listing_rated`, `homestead.alert_read`, plus `item.*` et `link.*`.
- **Événements écoutés** : `mail.triaged` (« Annonces de terrain »).
- **Écrans** : `/homestead`, `/homestead/espaces/[id]`, `/homestead/potager`, `/homestead/terrains`, `/homestead/dossier`, panneau « Homestead » du cockpit.
- **Routes** : `/api/homestead/espaces` (+ `/[id]`, `/[id]/depenses`, `/[id]/depenses/[transactionId]`), `/api/homestead/elements` (+ `/[id]`), `/api/homestead/plantes` (+ `/[id]`), `/api/homestead/terrains` (+ `/[id]`), `/api/homestead/criteres`.
- **Prompt** : `src/ai/prompts/land-alert.ts` (usage « terrains », Haiku).
- **Tests** : `tests/unit/homestead.test.ts`, `tests/integration/homestead.integration.ts`, parcours E2E « lot-7 ».
