# `src/domains/homestead` — module Homestead (lots 7 et 10)

Le projet d'autonomie : espaces × systèmes vitaux × phases × budget, éléments à prévoir, dépenses reliées aux finances, potager, recherche de terrain, dossier de transmission. Cahier des charges : [docs/cahier-des-charges/homestead.md](../../../docs/cahier-des-charges/homestead.md). Décision : [ADR 0033](../../../docs/decisions/0033-homestead.md).

TypeScript pur comme tout le cœur (ADR 0002). Le module **lit** les Finances (transactions d'Actual) et crée des tâches par les fonctions du module Tâches ; aucun module ne l'importe. Les règles sont dans `src/automations/knowledge-reminders.ts`, le prompt des alertes dans `src/ai/prompts/land-alert.ts`.

## Fichiers

| Fichier     | Rôle                                                                                                                                                                                     | Pur ? |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts` | Zones (dont les quatre systèmes), états, priorités, listes des plantes, codes depuis les libellés de Notion, mois en français, travaux du potager d'un mois, note d'un terrain, surfaces | oui   |
| `spaces.ts` | Espaces et éléments : création, modification, retrait, liste, vue d'ensemble zones × budget, dépenses reliées (lien `part_of`) et dépenses proposées                                     | non   |
| `plants.ts` | Plantes : création, modification, retrait, liste ; rappels du potager (une tâche par geste et par mois)                                                                                  | non   |
| `land.ts`   | Terrains : critères, annonces (sans doublon d'adresse), tri et notes d'Alex ; file de lecture des alertes mail                                                                           | non   |

### Plan 3D (lot 10, [ADR 0037](../../../docs/decisions/0037-plan-3d-du-homestead.md))

Repère : mètres, x vers l'est, y vers le sud, z vers le haut, origine au coin nord-ouest du terrain. La page est dans `src/app/(owner)/homestead/plan`, la scène et les fenêtres dans `src/components/homestead/plan` ; la règle « Entretien du Homestead » dans `src/automations/homestead-maintenance.ts`.

| Fichier            | Rôle                                                                                                                                                                           | Pur ? |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| `plan-format.ts`   | Catalogue : 23 sortes de parties et leurs valeurs par défaut, toits, matières, réseaux, sortes de lignes (couleur, trait), chauffages, fenêtres, noms de niveaux, étapes types | oui   |
| `plan-geometry.ts` | Emprise, contours, surface, point dans le terrain ; relief (taille, hauteur en un point, pinceau) ; pente d'une rigole ; bases des niveaux, niveau suivant                     | oui   |
| `plan-calc.ts`     | Bilan d'un réseau, détail pièce par pièce, besoin de chaleur, comparaison des chauffages, échéance au calendrier, mesure hors limites, moments du projet                       | oui   |
| `sun.ts`           | Position du soleil (NOAA simplifié), direction de la lumière dans le repère du plan, jours repères des saisons                                                                 | oui   |
| `plan.ts`          | Terrain et relief, parties (pose, réglages, retrait, remise ; espace créé ou relié ; étapes), niveaux, place des fenêtres                                                      | non   |
| `plan-networks.ts` | Lignes, flux estimés, options de chauffage                                                                                                                                     | non   |
| `maintenance.ts`   | Règles d'entretien : création (geste vérifié), « fait », règles dues, mesures à vérifier, alerte, tâche ouverte                                                                | non   |
| `plan-view.ts`     | Tout ce que la page affiche, en une lecture : plan, réseaux, entretien avec la mesure, chauffage comparé, étapes, plantes, appareils par zone                                  | non   |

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

## Tables du plan 3D (migration 0026)

`homestead_plan`, `homestead_parts`, `homestead_levels`, `homestead_lines`, `homestead_flows`, `homestead_maintenance`, `homestead_heat_options`, `homestead_windows` : voir [ARCHITECTURE.md](../../../docs/ARCHITECTURE.md#modèle-de-données-lot-10).

## Événements

- **Émis** : `homestead.space_changed` (créé ou modifié, état), `homestead.garden_reminded` (geste, nombre de plantes), `homestead.listing_added` (source), `homestead.listing_rated` (état), `homestead.alert_read` (nombre d'annonces), plus `item.*` et `link.*`. Plan 3D : `homestead.plan_changed`, `part_changed`, `line_changed`, `flow_changed`, `maintenance_changed`, `maintenance_due`, `heat_option_changed` (la sorte ou le réseau seulement). Jamais un nom, un lieu, une mesure ni un prix.
- **Audit** : `homestead.space_removed`, `homestead.element_removed`, `homestead.plant_removed`, `homestead.listing_removed`, `homestead.criteria_saved`, `homestead.part_removed`, `homestead.maintenance_removed`.
- **Écoutés** : `mail.triaged` → « Annonces de terrain ». « Calendrier potager » est programmée (8 h 20). `home.synced` → « Entretien du Homestead » (aussi chaque matin à 7 h 40).

## Règles

- La note d'un terrain se **calcule** à chaque lecture depuis les critères ; elle n'est pas stockée.
- Une alerte n'est lue que si l'expéditeur appartient à un domaine choisi (sous-domaine compris) et si le mail a moins de 14 jours ; Claude la lit sans outil.
- Les dépenses d'un espace sont lues dans Actual (lot 4) ; rien n'y est écrit.
- Un libellé de Notion inconnu est signalé à l'import et laissé vide, jamais deviné.
- Une partie du plan se planifie par son espace : état, phase, budget et dépenses ne sont jamais recopiés dans la partie. Retirer une partie l'archive (avec ses pièces) ; son espace reste.
- Une pièce suit son bâtiment (déplacement, archivage) ; la hauteur d'un bâtiment se calcule depuis ses niveaux ; on n'enlève qu'un niveau vide et au bord.
- Une règle d'entretien qui lance un geste est vérifiée à l'écriture (`checkServiceCall`) puis à l'exécution (`runHomeService`) : jamais serrure, alarme ni porte motorisée. Sur capteur, elle n'agit qu'au passage hors limites ; une valeur illisible ne conclut rien.
