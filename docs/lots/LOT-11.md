# Lot 11 — Trouvailles du Homestead

- **Branche** : `lot-11-trouvailles` (partie de `lot-10-homestead-3d` : la pull request se fusionne **après** les n° 40 et 41)
- **Livré le** : 4 décembre 2026, pour recette
- **Module** : Homestead (lot 7), nouvel écran « Trouvailles »
- **Demande d'Alex** : que devient le reste du Homestead de Notion (liste d'idées, sites et fournisseurs…) ? Le reprendre, et « si j'ai quelque chose à ajouter, que je puisse le faire vite et que ce soit facile pour moi dans le futur de retrouver toutes ces infos ».
- **Choix d'Alex au cadrage** : ajouter par le partage de l'iPhone, un champ unique dans SYLAS et la dictée à Siri ; Claude propose le rangement, Alex valide ; l'aperçu d'un lien avec son titre et son image.

## Périmètre livré

| Fonction                                                                                                                            | Où dans le code                                                                         | Où dans l'interface                                                |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Champ unique : un lien, une idée, ou les deux ; lien nettoyé ; un lien connu complète sa fiche                                      | `captureFind`, `splitInput`, `cleanUrl` (`finds.ts`, `finds-format.ts`), `QuickAddFind` | Homestead › Trouvailles, vue d'ensemble, palette ⌘K                |
| Partage de l'iPhone et dictée à Siri (jeton de portée « homestead », dépôt seul)                                                    | `/api/capture/homestead`, `TOKEN_SCOPES` (`capture.ts`)                                 | Réglages › Raccourcis iOS                                          |
| Aperçu d'un lien : titre, description, image (adresses publiques seulement, image vérifiée)                                         | `src/connectors/link-preview.ts`, `recordPreview` (`finds.ts`)                          | Cartes des trouvailles                                             |
| Rangement proposé par Claude Haiku sans outil : sorte, thème, titre, espace, besoin, prix, résumé                                   | `src/ai/prompts/homestead-find.ts`, `src/automations/homestead-finds.ts`                | « À trier » : choix préremplis, « Ranger »                         |
| Ranger à la main, corriger la proposition                                                                                           | `acceptProposal` (`finds.ts`), `/api/homestead/trouvailles/[id]/valider`, `InboxCard`   | « À trier »                                                        |
| Fiche d'une trouvaille : sorte, état, thème, rayon, espace, besoin, lien, prix, pour et contre, notes                               | `updateFind`, `removeFind` (`finds.ts`), `FindCard`                                     | « Modifier » sur une carte                                         |
| Retrouver : mots (sans accents), thème, sorte, état, espace ; les retenues et choisies d'abord                                      | `listFinds`, `findCounts` (`finds.ts`), recherche globale (`items.search_vector`)       | « Chercher », pastilles des thèmes, ⌘K                             |
| Trouvailles d'un espace                                                                                                             | `listFinds({ spaceId })`, `finds` de `loadPlanView` (`plan-view.ts`)                    | Fiche de l'espace ; fenêtre « Équipements et idées » du plan       |
| Import de Notion : catalogue par thème, boîte à idées, inspiration, ressources, guide et idées de vente (notes), équipements, lieux | `src/connectors/notion/homestead-finds.ts`, `scripts/import-notion.ts`                  | `npm run import:notion -- --catalogue … --equipements … --lieux …` |
| Lieux visités dans Terrains : pays, type de lieu, distance, risques auxquels il résiste                                             | `land.ts`, `format.ts` (`RESILIENCE`, `SETTLEMENTS`)                                    | Homestead › Terrains, « Le lieu »                                  |

## Décisions prises dans ce lot

- [ADR 0038](../decisions/0038-trouvailles-du-homestead.md) — une seule table pour les trois sortes ; un champ unique et un jeton de dépôt pour l'iPhone ; l'aperçu lu par le NAS, adresses publiques seulement ; Claude propose sans outil, Alex valide ; l'import garde thèmes, rayons, pour et contre.

## Modèle de données

- **0027_homestead_finds** : table `homestead_finds` ; `land_listings` complétée (pays, risques, distance, type de lieu, source « notion ») ; portée « homestead » des jetons ; fenêtre « finds » du plan.
- Nouveaux événements : `homestead.find_captured`, `homestead.find_changed`, `import.notion_finds_completed`.
- Nouvelle action d'audit : `homestead.find_removed`. Nouvelle sorte d'élément : `homestead_find`.
- Une règle au centre d'automatisations (45 au total) : « Trouvailles du Homestead » (à chaque ajout et import, et toutes les 10 minutes). Elle contacte les sites des liens (aperçu) et demande une proposition à Claude Haiku (usage « trouvailles »).

Détail : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-11), [src/domains/homestead/README.md](../../src/domains/homestead/README.md).

## Nouvelles dépendances

Aucune. L'aperçu des liens utilise `node:http` et `node:https` ; l'image est reconnue par la fonction du lot 8 (`sniffImage`).

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion (n° 40 et 41 d'abord) et `git pull` : `docker compose build` puis `docker compose up -d` (migration 0027). Puis :

1. **Importer le reste du Homestead** de Notion : [runbook, section lot 11](../runbooks/importer-depuis-notion.md#catalogue-équipements-et-lieux-du-homestead-lot-11) (essai, puis `--appliquer`).
2. **Les Raccourcis de l'iPhone** : [raccourci-homestead.md](../runbooks/raccourci-homestead.md).

Pour couper l'aperçu des liens (aucune requête vers les sites) : `SYLAS_LINK_PREVIEW=off` dans l'environnement du worker.

## Ce qui n'est volontairement pas dans ce lot

- **Lire la page entière d'un lien** (prix à jour, caractéristiques) : seul l'aperçu est lu ; le prix vient d'Alex ou de ce que la page annonce dans son titre ou sa description.
- **Suivre un prix** (alerte de baisse) : pas demandé.
- **Les images et fichiers de Notion** : leurs adresses expirent ; l'aperçu du lien les remplace.
- **Comparer des équipements côte à côte** : la recherche et les pour et contre suffisent pour commencer.

## Limites connues

- Un site qui refuse les robots, demande une connexion ou n'a pas d'Open Graph laisse la trouvaille sans image (trois essais, puis plus rien).
- Les liens courts (redirections de plus de trois sauts) et les pages de plus de 1 Mo n'ont pas d'aperçu.
- La proposition de Claude dépend des noms des espaces et des besoins : un espace mal nommé sera mal proposé.
- Une section du catalogue de Notion dont le titre ne ressemble à aucun thème arrive dans « Autres » (signalé à l'essai).

## Recette

Liste complète : [VERIFICATION-11.md](../recette/VERIFICATION-11.md).
