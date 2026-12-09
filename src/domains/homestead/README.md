# `src/domains/homestead` — module Homestead (lots 7, 10, 11 et 12)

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

| Fichier            | Rôle                                                                                                                                                                                                                       | Pur ? |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `plan-format.ts`   | Catalogue : 23 sortes de parties et leurs valeurs par défaut, toits, matières, réseaux, sortes de lignes (couleur, trait), chauffages, fenêtres, noms de niveaux, étapes types                                             | oui   |
| `plan-geometry.ts` | Emprise, contours, surface, point dans le terrain ; relief (taille, hauteur en un point, pinceau) ; pente d'une rigole ; bases des niveaux, niveau suivant ; rotation autour d'un parent ; forme des toits (pans, pignons) | oui   |
| `plan-calc.ts`     | Bilan d'un réseau, détail pièce par pièce, besoin de chaleur, comparaison des chauffages, échéance au calendrier, mesure hors limites, moments du projet                                                                   | oui   |
| `sun.ts`           | Position du soleil (NOAA simplifié), direction de la lumière dans le repère du plan, jours repères des saisons                                                                                                             | oui   |
| `plan.ts`          | Terrain et relief, parties (pose, réglages, retrait, remise ; espace créé ou relié ; étapes), niveaux, place des fenêtres                                                                                                  | non   |
| `plan-networks.ts` | Lignes, flux estimés, options de chauffage                                                                                                                                                                                 | non   |
| `maintenance.ts`   | Règles d'entretien : création (geste vérifié), « fait », règles dues, mesures à vérifier, alerte, tâche ouverte                                                                                                            | non   |
| `plan-view.ts`     | Tout ce que la page affiche, en une lecture : plan, réseaux, entretien avec la mesure, chauffage comparé, étapes, plantes, appareils par zone                                                                              | non   |

### Meubles et « Chez moi » (lot 12, [ADR 0039](../../../docs/decisions/0039-bibliotheque-3d.md))

Les parties portent leur maison (`site` : `homestead` ou `home`). « Chez moi », le logement d'aujourd'hui, réutilise tout l'atelier (bâtiments, niveaux, pièces) avec sa propre emprise (`home_plan`), sans relief, réseaux, entretien, chauffage ni espace du lot 7. Un meuble (`furniture`) se pose dans une pièce, une pièce extérieure, un kiosque ou une « autre » partie de la même maison, suit sa pièce et part avec elle. Lot 12B ([ADR 0040](../../../docs/decisions/0040-objets-meubles-demenagement.md)) : un meuble a une forme (`furniture_style` : bibliothèque, commode, table, siège, lit, autre ; `FURNITURE_STYLES` dans `plan-format.ts`) — une table, un siège, un lit n'ont qu'un dessus — et peut être un objet de l'inventaire (`object_id`, une fois par maison).

| Fichier        | Rôle                                                                                                                                                                                                            | Pur ? |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `furniture.ts` | Étagères d'un meuble (`furniture_shelves`) : découpe en colonnes × étagères à vraies mesures (ou, lot 12B, le seul dessus d'une table), redécoupe qui garde les cases restantes, genre et hauteur d'une étagère | non   |

Les livres rangés sur ces étagères sont dans `src/domains/inventory/library.ts`.

### Trouvailles (lot 11, [ADR 0038](../../../docs/decisions/0038-trouvailles-du-homestead.md))

Équipements et fournisseurs, idées et liens utiles pour la maison, ajoutés en un geste (champ unique, partage ou dictée de l'iPhone) puis rangés sur proposition de Claude. La page est `src/app/(owner)/homestead/trouvailles`, les cartes dans `src/components/homestead/finds.tsx`, l'aperçu des liens dans `src/connectors/link-preview.ts`, la règle dans `src/automations/homestead-finds.ts`, l'import dans `src/connectors/notion/homestead-finds.ts`.

| Fichier           | Rôle                                                                                                                                                                                                               | Pur ? |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| `finds-format.ts` | Sortes, états, quinze thèmes (et leurs mots pour reconnaître un titre de Notion), lien nettoyé (`cleanUrl`), site, séparation lien / texte d'un ajout (`splitInput`), titre provisoire, pour ou contre d'une ligne | oui   |
| `finds.ts`        | Ajout rapide (sans doublon de lien), création, modification, validation d'une proposition, retrait ; recherche et filtres, « À trier », compteurs, image ; files de l'aperçu et des propositions pour le worker    | non   |

## Tables (migration 0023)

| Table                      | Contenu                                                                                                                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `homestead_spaces`         | Un espace par élément `homestead_item` (`metadata.sub = "space"`) : zones, état, priorité, phase (1 à 9), budget                                                                                                 |
| `homestead_elements`       | Un élément par `homestead_item` (`metadata.sub = "element"`) : état, coût, adresse web                                                                                                                           |
| `homestead_element_spaces` | Les espaces d'un élément                                                                                                                                                                                         |
| `plants`                   | Une plante par élément `plant` : cycle, difficulté, état, mois de semis, plantation et récolte, exposition, sol, résistances…                                                                                    |
| `garden_reminders`         | Les rappels déjà créés (mois × geste) : jamais deux fois la même tâche                                                                                                                                           |
| `land_criteria`            | Une seule ligne : prix maximum, surface minimum, domaines des sites dont les alertes sont lues                                                                                                                   |
| `land_listings`            | Une annonce par élément `land_listing` : adresse (unique), site, commune, prix, surface, état, notes d'Alex, mail d'origine ; depuis le lot 11, pays, type de lieu, distance et risques auxquels le lieu résiste |
| `land_extractions`         | File des alertes mail à lire : état, essais, nombre d'annonces, erreur                                                                                                                                           |

## Tables du plan 3D (migration 0026)

`homestead_plan`, `homestead_parts`, `homestead_levels`, `homestead_lines`, `homestead_flows`, `homestead_maintenance`, `homestead_heat_options`, `homestead_windows` : voir [ARCHITECTURE.md](../../../docs/ARCHITECTURE.md#modèle-de-données-lot-10).

## Table des trouvailles (migration 0027)

| Table             | Contenu                                                                                                                                                                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `homestead_finds` | Une trouvaille par élément `homestead_find` : sorte (vide tant qu'« à trier »), état, thème, rayon, espace et besoin, lien (unique), site, prix, pour et contre, canal et texte d'origine ; aperçu (état, essais, titre, description, image ≤ 500 Ko) ; proposition de Claude (état, essais, contenu) |

## Événements

- **Émis** : `homestead.space_changed` (créé ou modifié, état), `homestead.garden_reminded` (geste, nombre de plantes), `homestead.listing_added` (source), `homestead.listing_rated` (état), `homestead.alert_read` (nombre d'annonces), plus `item.*` et `link.*`. Plan 3D : `homestead.plan_changed`, `part_changed`, `line_changed`, `flow_changed`, `maintenance_changed`, `maintenance_due`, `heat_option_changed` (la sorte ou le réseau seulement). Trouvailles : `homestead.find_captured` (canal, avec ou sans lien), `homestead.find_changed` (geste, sorte), `import.notion_finds_completed` (des nombres). Depuis le lot 12, `homestead.part_changed` dit aussi la maison, et `homestead.plan_changed` peut dire « home » (taille de « Chez moi »). Jamais un nom, un lieu, une mesure ni un prix.
- **Audit** : `homestead.space_removed`, `homestead.element_removed`, `homestead.plant_removed`, `homestead.listing_removed`, `homestead.criteria_saved`, `homestead.part_removed`, `homestead.maintenance_removed`, `homestead.find_removed`.
- **Écoutés** : `mail.triaged` → « Annonces de terrain ». « Calendrier potager » est programmée (8 h 20). `home.synced` → « Entretien du Homestead » (aussi chaque matin à 7 h 40). `homestead.find_captured` et `import.notion_finds_completed` → « Trouvailles du Homestead » (aussi toutes les 10 minutes).

## Règles

- La note d'un terrain se **calcule** à chaque lecture depuis les critères ; elle n'est pas stockée.
- Une alerte n'est lue que si l'expéditeur appartient à un domaine choisi (sous-domaine compris) et si le mail a moins de 14 jours ; Claude la lit sans outil.
- Les dépenses d'un espace sont lues dans Actual (lot 4) ; rien n'y est écrit.
- Un libellé de Notion inconnu est signalé à l'import et laissé vide, jamais deviné.
- Une partie du plan se planifie par son espace : état, phase, budget et dépenses ne sont jamais recopiés dans la partie. Retirer une partie l'archive (avec ses pièces) ; son espace reste.
- Une pièce suit son bâtiment (déplacement, archivage) ; la hauteur d'un bâtiment se calcule depuis ses niveaux ; on n'enlève qu'un niveau vide et au bord.
- Une règle d'entretien qui lance un geste est vérifiée à l'écriture (`checkServiceCall`) puis à l'exécution (`runHomeService`) : jamais serrure, alarme ni porte motorisée. Sur capteur, elle n'agit qu'au passage hors limites ; une valeur illisible ne conclut rien.
- Un lien n'existe qu'une fois parmi les trouvailles : un second ajout du même lien complète les notes de la fiche existante. Un lien est nettoyé (suivi, ancre) et refusé s'il porte un identifiant ou n'est pas http(s).
- Une trouvaille « à trier » n'a pas encore de sorte ; elle n'en sort que rangée par Alex (proposition validée ou choix à la main). Claude ne range jamais seul.
- L'aperçu d'un lien ne contacte que des adresses publiques ; son image n'est gardée que si ses octets sont un JPEG, un PNG ou un WebP.
