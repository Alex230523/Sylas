# Homestead

| Lot | Difficulté | Urgence | État                                                                 | Identifiant |
| --- | ---------- | ------- | -------------------------------------------------------------------- | ----------- |
| 7   | 3/5        | 2/5     | Livré, en recette (lot 07) ; plan 3D : lot 10 ; trouvailles : lot 11 | `homestead` |

Le projet d'autonomie : lieux, systèmes, phases et budget.

## Fonctionnalités

- Lieux × systèmes d'autonomie (eau, énergie, nourriture, déchets) × phases × budget. — **Livré** ([ADR 0033](../decisions/0033-homestead.md)) : espaces avec zones (dont les quatre systèmes), état, priorité, phase et budget ; éléments à prévoir (coût, état, adresse) rattachés à un ou plusieurs espaces ; vue zones × budget × dépensé, avec depuis le 9 décembre 2026 une barre d'avancement du budget par zone (dépassement en orange).
- Financement relié aux finances. — **Livré** : les dépenses d'Actual (lot 4) se relient à un espace ; SYLAS propose celles des 90 derniers jours.
- Recherche de terrain notée sur les critères d'Alex. — **Livré** : critères (prix maximum, surface minimum), annonces notées sur 100 (prix, surface, puis isolement, accès et climat notés par Alex), triées (nouvelle, à visiter, favorite, écartée).
- Calendrier potager. — **Livré** : plantes avec leurs mois de semis, plantation et récolte ; tableau des douze mois ; une tâche par geste chaque mois.
- Dossier de transmission. — **Livré** : page imprimable (espaces par phase, éléments, plantes, notes de catégorie « Homestead »).

### Plan 3D (lot 10, [ADR 0037](../decisions/0037-plan-3d-du-homestead.md))

Depuis le 9 décembre 2026, le menu Maison › Homestead › Plan 3D ouvre directement une vue : Plan, Eau, Électricité, Chaleur ou Déchets (`/homestead/plan?vue=eau`, `electricite`, `chaleur`, `dechets`) ; l'adresse suit la vue choisie dans l'atelier.

- Plan 3D libre du terrain (tourner, zoomer), style méditerranéen doux : pierre grise, enduit clair, bois, arcades, tuiles ou toits végétalisés, cyprès et oliviers. — **Livré** : 23 sortes de parties (bâtiment, pièce, cloître ou cour, kiosque, pergola, terrasse, allée, bac, serre, verger, arbre, haie, poulailler, piscine naturelle, bassin, fontaine, puits, citerne, phyto-épuration, panneaux, batterie, compost, autre).
- Clic sur une partie → fenêtres flottantes sur les côtés, toutes ouvertes, déplaçables, place retenue. — **Livré** : Aperçu, Énergie, Eau, Entretien et automatisations, Actions (appareils de sa zone Home Assistant), À faire, Budget, Plantes.
- Ajouter, déplacer, régler, enlever une partie ; planifier une partie (étapes et budget). — **Livré** : sur l'ordinateur (« Modifier le plan ») ; une partie à planifier crée ou reprend son espace (état, phase, budget, dépenses d'Actual) ; étapes types en tâches ; enlever = archiver, remettre d'un clic.
- Maison sur plusieurs niveaux, découpée en pièces. — **Livré** : étages et sous-sols ajoutés d'un clic, pièces par niveau, vue « Sans toits » et niveau regardé. Tourner un bâtiment fait tourner ses pièces et leurs meubles autour de son centre (tourner une pièce, ses meubles) ; une pièce ou un meuble ajouté à une partie tournée est tourné avec elle. Toits à deux pans avec pignons dans le plan des murs, à quatre pans avec un faîtage, appentis avec ses murs ; le débord passe sous le haut des murs.
- Terrain : un rectangle, puis les vrais contours ; relief modelable. — **Livré** : dimensions, contours en points, position (pour le soleil), nord, annonce reliée ; pinceau monter, creuser, aplanir, adoucir.
- Points d'eau et rigoles, avec avertissement quand une rigole remonte. — **Livré** : lignes tracées point par point ; pente calculée sur le relief.
- Curseur du soleil (heure et saison). — **Livré** : 21 décembre, mars, juin, septembre ; de 5 h à 22 h.
- Vues réseau Eau, Électricité, Chaleur, Déchets : bilan global à gauche, détail pièce par pièce. — **Livré** : estimations par jour (consomme, produit, stocke), capteur de Home Assistant relié quand il existe ; légende écrite. Depuis le 9 décembre 2026 ([évolution](../evolutions/2026-12-09-l-appareils-connectes-relies-au-plan.md)), le capteur se **choisit dans une liste** (ceux dont l'unité va avec le réseau en tête, nom repris), et un compteur se relie aussi depuis la page Maison (« Relier au plan ») ; marche à suivre : [ajouter-un-appareil-connecte.md](../runbooks/ajouter-un-appareil-connecte.md).
- Comparer les chauffages. — **Livré** : options sur dix ans (installation et énergie), besoin estimé ou saisi.
- Entretien au calendrier et sur capteur (piscine, citerne…). — **Livré** : tâche, notification ou geste vérifié de Home Assistant.
- iPhone : consultation seulement. — **Livré** : vue, fenêtres empilées, gestes et « fait » ; pas d'édition.

### Trouvailles (lot 11, [ADR 0038](../decisions/0038-trouvailles-du-homestead.md))

- Reprendre le reste du Homestead de Notion : catalogue de produits et fournisseurs par thème, boîte à idées, « Design & Inspiration », outils et ressources, guide esthétique, idées de vente, équipements repérés, lieux visités. — **Livré** : trouvailles (équipement, idée, lien utile) avec thème, rayon, état, pour et contre ; deux notes ; les lieux dans Terrains (pays, type de lieu, distance, risques auxquels il résiste).
- Ajouter vite : partage de l'iPhone, un champ unique, la dictée. — **Livré** : champ unique (Trouvailles, vue d'ensemble, palette ⌘K) ; Raccourcis « Pour le Homestead » (feuille de partage) et « Dis Siri, Homestead » (jeton de portée « homestead ») ; un lien déjà connu complète sa fiche au lieu d'en créer une seconde.
- Aperçu d'un lien (titre et image). — **Livré** : lu par le NAS, adresses publiques seulement ; image vérifiée par ses octets.
- Rangement : Claude propose, Alex valide. — **Livré** : sorte, thème, titre, espace, besoin et prix proposés par Claude Haiku sans outil ; carte « À trier » préremplie, corrigée ou validée d'un clic.
- Retrouver facilement. — **Livré** : recherche par mots (sans accents, dans le titre, les notes, le site, les pour et contre, le titre de la page), thème, sorte, état, espace ; recherche globale ; trouvailles d'un espace sur sa fiche et dans la fenêtre « Équipements et idées » du plan 3D.

## Données et connecteurs

Import Notion : « Rooms - Homestead » (espaces), « Catégories élément » (éléments), « Plantes et arbre » (plantes), avec leurs relations (`npm run import:notion -- --espaces … --elements … --plantes …`). Lot 11 : la page « Projet Homestead », « Éléments - Homestead » et « Recherche d'endroit » (`--catalogue … --equipements … --lieux …`). Finances (transactions d'Actual), Mails (alertes des sites immobiliers). Aperçu des liens partagés (`src/connectors/link-preview.ts`).

## Automatisations

| Automatisation           | Déclencheur → résultat                                                                                                                                | Lot | État  |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| Annonces de terrain      | Alertes mail des sites immobiliers → annonces extraites et notées sur les critères (surface, prix, isolement, accès, risques climatiques)             | 7   | Livré |
| Calendrier potager       | Plantes de la base → rappels de semis, plantation et récolte                                                                                          | 7   | Livré |
| Entretien du Homestead   | Règle d'entretien due au calendrier (7 h 40) ou mesure qui passe hors limites (relecture de Home Assistant) → tâche, notification ou geste            | 10  | Livré |
| Trouvailles du Homestead | Trouvaille ajoutée ou catalogue importé (et toutes les 10 minutes) → aperçu du lien lu par le NAS, puis rangement proposé par Claude Haiku sans outil | 11  | Livré |

Les alertes sont lues par Claude Haiku **sans outil**, seulement si l'expéditeur appartient aux sites choisis (Homestead › Terrains). Le potager et l'entretien ne demandent rien à Claude ; l'entretien n'agit que selon les conditions posées par Alex, jamais sur une serrure, l'alarme ou une porte motorisée.

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `homestead_item` (espace ou élément, `metadata.sub`), `plant` (Plante), `land_listing` (Annonce de terrain), `homestead_find` (Trouvaille, lot 11).

## Liens avec les autres modules

Finances (dépenses reliées), Tâches (rappels du potager, étapes et entretien du plan), Maison (appareils et capteurs par zone), Mails (alertes), Notes (dossier de transmission, [[mentions]], guide esthétique), Réglages (jeton « homestead » des Raccourcis), Cockpit (potager du mois, terrains à regarder).

## Points ouverts

- Pas de carte des terrains : la commune suffit pour trier ; la carte des voyages (lot 6) pourra les montrer plus tard.
- Lecture des pages d'annonce (au-delà de l'alerte) : non, les sites l'interdisent souvent.
- Chauffage : pas encore choisi ; la vue Chaleur compare les options sur dix ans.
- Consommation extérieure : estimée d'abord ; puis un sous-compteur par circuit extérieur (par exemple un Shelly Pro EM dans le tableau) ou un appareil qui mesure lui-même, relié par son capteur. Les lampes solaires autonomes restent hors bilan.

## Contrat du module

Détail technique : [src/domains/homestead/README.md](../../src/domains/homestead/README.md).

- **Tables** (migration 0023) : `homestead_spaces`, `homestead_elements`, `homestead_element_spaces`, `plants`, `garden_reminders`, `land_criteria`, `land_listings`, `land_extractions` ; (migration 0026, plan 3D) `homestead_plan`, `homestead_parts`, `homestead_levels`, `homestead_lines`, `homestead_flows`, `homestead_maintenance`, `homestead_heat_options`, `homestead_windows` ; (migration 0027, trouvailles) `homestead_finds`, et `land_listings` complétée (pays, type de lieu, distance, risques).
- **Événements émis** : `homestead.space_changed`, `homestead.garden_reminded`, `homestead.listing_added`, `homestead.listing_rated`, `homestead.alert_read`, `homestead.plan_changed`, `homestead.part_changed`, `homestead.line_changed`, `homestead.flow_changed`, `homestead.maintenance_changed`, `homestead.maintenance_due`, `homestead.heat_option_changed`, `homestead.find_captured`, `homestead.find_changed`, `import.notion_finds_completed`, plus `item.*` et `link.*`.
- **Événements écoutés** : `mail.triaged` (« Annonces de terrain »), `home.synced` (« Entretien du Homestead »), `homestead.find_captured` et `import.notion_finds_completed` (« Trouvailles du Homestead »).
- **Écrans** : `/homestead`, `/homestead/espaces/[id]`, `/homestead/potager`, `/homestead/terrains`, `/homestead/dossier`, `/homestead/plan`, `/homestead/trouvailles`, panneau « Homestead » du cockpit.
- **Routes** : `/api/homestead/espaces` (+ `/[id]`, `/[id]/depenses`, `/[id]/depenses/[transactionId]`), `/api/homestead/elements` (+ `/[id]`), `/api/homestead/plantes` (+ `/[id]`), `/api/homestead/terrains` (+ `/[id]`), `/api/homestead/criteres` ; plan 3D : `/api/homestead/plan` (GET, PATCH), `/relief`, `/parties` (+ `/[id]`, `/[id]/restaurer`, `/[id]/etapes`, `/[id]/niveaux`, `/[id]/niveaux/[level]`, `/[id]/fenetres`), `/lignes` (+ `/[id]`), `/flux` (+ `/[id]`), `/chauffage` (+ `/[id]`), `/entretien` (+ `/[id]`, `/[id]/fait`) ; trouvailles : `/api/homestead/trouvailles` (POST), `/[id]` (PATCH, DELETE), `/[id]/valider`, `/[id]/image`, et `/api/capture/homestead` (jeton « homestead »).
- **Prompt** : `src/ai/prompts/land-alert.ts` (usage « terrains », Haiku) ; `src/ai/prompts/homestead-find.ts` (usage « trouvailles », Haiku).
- **Tests** : `tests/unit/homestead.test.ts`, `tests/integration/homestead.integration.ts`, parcours E2E « lot-7 » ; plan 3D : `tests/unit/homestead-plan.test.ts`, `tests/integration/homestead-plan.integration.ts`, parcours E2E « lot-10 » ; trouvailles : `tests/unit/homestead-finds.test.ts`, `tests/integration/homestead-finds.integration.ts`, parcours E2E « lot-11 ».

## Rendu soigné du plan 3D (30 décembre 2026)

**Livré** : ciel en dégradé qui éclaire la scène et suit le soleil, ombres de contact, ombres portées cadrées sur le bâti, matières dessinées (tuiles, bardage, pierre, crépi, herbe), détails d'architecture (encadrements d'arcades, soubassement, bandeaux, gouttières) arbres au feuillage en plusieurs masses, et pièces aux murs épais coupés à 1,20 m en « Sans toits ». Bouton « Rendu soigné » dans la barre du plan, activé par défaut, retenu sur l'appareil. Détail : `docs/evolutions/2026-12-30-e-plan-3d-rendu-soigne.md`.
