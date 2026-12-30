# `src/domains/inventory` — module Inventaire (lots 8, 12 et 12B)

Bibliothèque, objets (valeur, garantie, photo, facture, achat), wishlist et prêts. Cahier des charges : [docs/cahier-des-charges/inventaire.md](../../../docs/cahier-des-charges/inventaire.md). Décision : [ADR 0034](../../../docs/decisions/0034-inventaire.md).

TypeScript pur comme tout le cœur (ADR 0002). Le module **lit** les Documents (factures, papiers d'identité) et les Finances (transactions d'Actual), lit les fiches du CRM et crée des tâches par les fonctions du module Tâches. Le Hall of Fame l'importe pour compter les livres lus (`booksReadBetween`). La fiche d'un livre vient du connecteur `src/connectors/openlibrary.ts` (branché par le port `BookSource` de `scan.ts`), l'import Notion de `src/connectors/notion/inventory.ts`, les règles de `src/automations/inventory-reminders.ts`.

## Fichiers

| Fichier                                         | Rôle                                                                                                                                                                                                                                                                  | Pur ?     |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `format.ts`                                     | ISBN (10 → 13, clés de contrôle), états et formats des livres, dates de lecture, catégories d'objets, état d'une garantie, totaux pour l'assurance, priorités des envies, état d'un prêt, type d'image d'après ses octets, libellés de Notion                         | oui       |
| `books.ts`                                      | Livres : ajout (un ISBN = un livre), modification (dates de lecture posées au changement d'état), couverture, retrait, liste et recherche, comptes, livres lus sur une période                                                                                        | non       |
| `scan.ts`                                       | « Ajouter par l'ISBN » : livre existant, ou fiche et couverture lues par la source (Open Library), ou raison de la fiche à la main (inconnu, indisponible, coupé) ; livre déjà là sans ISBN de même titre : « c'est ce livre-ci ? » (`isbnlessMatches`, `attachIsbn`) | non       |
| `objects.ts`                                    | Objets : création, modification, photo, retrait, liste (pièce, collection, recherche), factures reliées (`attached_to`), achat relié (`paid_by`) et achats proposés, garanties à rappeler                                                                             | non       |
| `amazon.ts`                                     | Lot 20 : commandes de l'export Amazon — lecture tolérante (export actuel ou ancien rapport, annulations écartées, colis additionnés), articles à trier, « + Inventaire » (objet avec garantie légale de deux ans), « Ignorer » ; jamais de dépense créée              | non       |
| `wishes.ts`                                     | Envies : création, modification, retrait, « Je l'ai » (objet créé et relié, `created_from`)                                                                                                                                                                           | non       |
| `consumables.ts`                                | 30/12/2026 : consommables — stock, seuil d'alerte par article, entamer (-1) ou racheter, alerte une fois par épisode ; les médicaments d'un traitement restent dans Santé                                                                                             | non       |
| `consumable-shopping.ts`                        | Fin des courses avec le stock (ADR 0080) : les consommables cochés remontent en stock et le panier se range, en une transaction                                                                                                                                       |
| `lodgings.ts`                                   | 30/12/2026 : les logements où ranger (maisons du plan, biens de Finances « utilisés par moi »), le contenu de chacun, « Rangé dans », « Tout ranger ici »                                                                                                             | non       |
| `receipt.ts`                                    | 30/12/2026 : le ticket ou la facture (PDF) relié à un objet, lu par Claude, remplit les champs vides de la fiche (ADR 0052)                                                                                                                                           | non       |
| `public-wishlist.ts`, `public-wishlist-page.ts` | 30/12/2026 (ADR 0081) : la wishlist par un lien sans compte — liens (empreinte seulement), lecture et « je le prends » par jeton, remise à zéro aveugle ; la page HTML sans script                                                                                    | non / oui |
| `loans.ts`                                      | Prêts : ouvrir (tâche de rappel reliée à l'objet et à la personne), rendre (tâche cochée), en retard                                                                                                                                                                  | non       |
| `library-format.ts`                             | Lot 12 : genres et leur lecture dans les sujets d'Open Library, reliures et mesures estimées d'un livre, découpe d'un meuble en étagères, place prise, proposition de rangement par genre (`proposeShelving`), rangs (`reorder`)                                      | oui       |
| `library.ts`                                    | Lots 12 et 12B : où est chaque livre (et objet) dans chaque maison — vue d'une maison et d'un meuble, poser / déplacer / retirer (rangs sans trou), scanner une étagère, proposition puis application du pré-tri, couleur des dos, menus d'étagères                   | non       |
| `genres.ts`                                     | Lot 12 : file du worker (livres sans genre), sujets d'Open Library, propositions de genre, validation par Alex                                                                                                                                                        | non       |
| `categories.ts`                                 | Lot 12B : catégories des objets à deux niveaux — arbre et comptes, chemin (« Antiquité › Horlogerie »), résolution d'une catégorie (identifiant ou code d'origine), ajout, renommage, ordre, retrait sans perte d'objet                                               | non       |
| `shared-library.ts`                             | Lot 16 : l'espace « Livres » des proches — ce qu'ils voient de la bibliothèque (fiche publique, disponible ou non, jamais les envies ni les notes), couverture, demander un livre (tâche « à trier » pour Alex), retirer sa demande                                   | non       |
| `moving-format.ts`                              | Lot 12B : plan de déménagement (`movingPlan`) — cartons par trajet, ordre d'arrivée, ~70 cm de dos, fragiles seuls, objets trop grands, meubles, sans place prévue                                                                                                    | oui       |

## Tables (migration 0024)

| Table                       | Contenu                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `books`                     | Un livre par élément `book` : ISBN-13 (unique), auteurs, éditeur, année, pages, format, état, note, dates de lecture, étagère, couverture (500 Ko au plus)                     |
| `inventory_objects`         | Un objet par élément `object` : catégorie, pièce, collection, marque, modèle, série, quantité, achat, prix, valeur, garantie (et dernier rappel), photo (5 Mo)                 |
| `amazon_order_lines` (0056) | Lot 20 : un article par commande Amazon (clé : commande + ASIN), en attente, ajouté (objet créé) ou ignoré                                                                     |
| `wishes`                    | Une envie par élément `wish` : prix, adresse web, priorité (six, dont les cinq d'Alex), catégories (`categories`, la première dans `category`), date d'obtention et objet créé |
| `consumables` (30/12/2026)  | Un consommable par élément `consumable` : quantité, seuil d'alerte, unité, rangement, alerte de l'épisode en cours                                                             |
| `loans`                     | Les prêts : élément prêté, sens (prêté, emprunté), fiche du CRM ou nom, dates, tâche de rappel, dernier avertissement de retard ; un seul prêt ouvert par élément              |
| `placements` (0028)         | Lot 12 : la place d'un élément dans une maison (`home` ou `homestead`) : étagère (`furniture_shelves`, voir `src/domains/homestead/furniture.ts`) et rang de gauche à droite   |

Lot 12 (migration 0028) : `books` gagne `genre`, `genre_proposal`, `genre_source`, `genre_attempts`, `subjects`, `binding`, `height_cm`, `thickness_mm`, `spine_color`.

Lot 12B (migration 0029) : nouvelle table `object_categories` (deux niveaux) ; `inventory_objects` gagne `category_id`, `width_cm`, `height_cm`, `depth_cm`, `fragile` ; les meubles du plan (`homestead_parts`) gagnent `furniture_style` et `object_id`.

Lot 16 (migration 0037) : `member_book_requests`, les demandes de livre des proches (proche, livre, tâche d'Alex, annulation). Une demande est en cours tant qu'elle n'est ni annulée, ni tranchée (tâche close ou archivée), ni suivie d'un prêt du livre.

## Événements

- **Émis** : `inventory.book_added` (source, format, état), `inventory.book_status`, `inventory.object_saved`, `inventory.image_changed` (couverture ou photo), `inventory.wish_saved`, `inventory.wish_obtained`, `inventory.loan_opened` (sens, avec ou sans date), `inventory.loan_closed` (en retard ou non), `inventory.loan_overdue`, `inventory.warranty_reminded`, `import.notion_inventory_completed`, et au lot 12 `inventory.shelves_changed`, `inventory.placement_changed`, `inventory.genre_proposed`, `inventory.genre_set`, au lot 12B `inventory.categories_changed` (action, niveau), plus `item.*` et `link.*`. Jamais un titre, un nom, un prix ni un numéro de série (ni un genre de livre précis ni un nom de meuble).
- **Émis (lot 16)** : `member.book_requested`, `member.book_request_cancelled` (l'élément est le livre ; ni titre ni nom) ; `member.wish_reserved`, `member.wish_released` (sans élément ni charge utile : une envie prise est une surprise pour Alex, `shared-wishlist.ts`).
- **Audit** : `inventory.book_removed`, `inventory.object_removed`, `inventory.wish_removed`.
- **Écoutés** : `inventory.book_added` et `import.notion_inventory_completed` réveillent « Genre des livres » (lot 12, aussi toutes les 15 minutes). « Fin de garantie » (8 h 25) et « Prêts en retard » (18 h 05) sont programmées.

## Règles

- Une image (couverture, photo) est acceptée d'après **ses octets** (JPEG, PNG, WebP), jamais d'après le type annoncé ; elle est servie avec `nosniff` et une CSP qui interdit tout.
- Un ISBN déjà présent rend le livre existant ; l'ajout prend un verrou consultatif pour que deux scans simultanés n'en fassent pas deux.
- Un livre importé de Notion garde ses dates telles quelles (« lu » sans date ne devient pas « lu aujourd'hui »).
- Les schémas de modification passent par `patchOf` : un champ absent reste absent.
- Rien de l'inventaire n'est envoyé à Claude, sauf (lot 12) le titre et les auteurs d'un livre au genre flou, pour proposer un genre ; Alex valide, et un genre choisi à la main n'est jamais remplacé.
- Seuls les livres papier possédés (ni envie, ni numérique, ni audio) se rangent sur une étagère ; un livre a au plus une place par maison.
- La couleur d'un dos vient du navigateur (couverture réduite à un pixel) ; une couverture changée l'efface.
- Lot 12B : un objet se range comme un livre (sa largeur compte ; 15 × 20 cm supposés sans mesures). Le pré-tri ne déplace jamais un objet et ne range des livres que dans les bibliothèques. Un objet qui est un meuble du plan ne se pose pas sur une étagère.
- Lot 12B : retirer une catégorie ne perd aucun objet (sous-catégorie → sa catégorie ; catégorie → « Autre ») ; « Autre » ne se retire pas. `category` garde le code du premier niveau pour les filtres, les événements, l'import et la wishlist.
