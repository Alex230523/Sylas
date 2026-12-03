# `src/domains/homestead` — module Homestead (lot 7)

Le projet d'autonomie : espaces × systèmes vitaux × phases × budget, éléments à prévoir, dépenses reliées aux finances, potager, recherche de terrain, dossier de transmission. Cahier des charges : [docs/cahier-des-charges/homestead.md](../../../docs/cahier-des-charges/homestead.md). Décision : [ADR 0033](../../../docs/decisions/0033-homestead.md).

TypeScript pur comme tout le cœur (ADR 0002). Le module **lit** les Finances (transactions d'Actual) et crée des tâches par les fonctions du module Tâches ; aucun module ne l'importe. Les règles sont dans `src/automations/knowledge-reminders.ts`, le prompt des alertes dans `src/ai/prompts/land-alert.ts`.

## Fichiers

| Fichier     | Rôle                                                                                                                                                                                     | Pur ? |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts` | Zones (dont les quatre systèmes), états, priorités, listes des plantes, codes depuis les libellés de Notion, mois en français, travaux du potager d'un mois, note d'un terrain, surfaces | oui   |
| `spaces.ts` | Espaces et éléments : création, modification, retrait, liste, vue d'ensemble zones × budget, dépenses reliées (lien `part_of`) et dépenses proposées                                     | non   |
| `plants.ts` | Plantes : création, modification, retrait, liste ; rappels du potager (une tâche par geste et par mois)                                                                                  | non   |
| `land.ts`   | Terrains : critères, annonces (sans doublon d'adresse), tri et notes d'Alex ; file de lecture des alertes mail                                                                           | non   |

## Tables (migration 0023)

| Table                      | Contenu                                                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `homestead_spaces`         | Un espace par élément `homestead_item` (`metadata.sub = "space"`) : zones, état, priorité, phase (1 à 9), budget              |
| `homestead_elements`       | Un élément par `homestead_item` (`metadata.sub = "element"`) : état, coût, adresse web                                        |
| `homestead_element_spaces` | Les espaces d'un élément                                                                                                      |
| `plants`                   | Une plante par élément `plant` : cycle, difficulté, état, mois de semis, plantation et récolte, exposition, sol, résistances… |
| `garden_reminders`         | Les rappels déjà créés (mois × geste) : jamais deux fois la même tâche                                                        |
| `land_criteria`            | Une seule ligne : prix maximum, surface minimum, domaines des sites dont les alertes sont lues                                |
| `land_listings`            | Une annonce par élément `land_listing` : adresse (unique), site, commune, prix, surface, état, notes d'Alex, mail d'origine   |
| `land_extractions`         | File des alertes mail à lire : état, essais, nombre d'annonces, erreur                                                        |

## Événements

- **Émis** : `homestead.space_changed` (créé ou modifié, état), `homestead.garden_reminded` (geste, nombre de plantes), `homestead.listing_added` (source), `homestead.listing_rated` (état), `homestead.alert_read` (nombre d'annonces), plus `item.*` et `link.*`. Jamais un nom, un lieu ni un prix.
- **Audit** : `homestead.space_removed`, `homestead.element_removed`, `homestead.plant_removed`, `homestead.listing_removed`, `homestead.criteria_saved`.
- **Écoutés** : `mail.triaged` → « Annonces de terrain ». « Calendrier potager » est programmée (8 h 20).

## Règles

- La note d'un terrain se **calcule** à chaque lecture depuis les critères ; elle n'est pas stockée.
- Une alerte n'est lue que si l'expéditeur appartient à un domaine choisi (sous-domaine compris) et si le mail a moins de 14 jours ; Claude la lit sans outil.
- Les dépenses d'un espace sont lues dans Actual (lot 4) ; rien n'y est écrit.
- Un libellé de Notion inconnu est signalé à l'import et laissé vide, jamais deviné.
