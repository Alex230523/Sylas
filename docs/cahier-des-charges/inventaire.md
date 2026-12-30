# Inventaire digital

| Lot | Difficulté | Urgence | État                                                             | Identifiant  |
| --- | ---------- | ------- | ---------------------------------------------------------------- | ------------ |
| 8   | 2/5        | 2/5     | Livré, en recette (lot 08) ; bibliothèque en 3D : lots 12 et 12B | `inventaire` |

Bibliothèque, objets, collections, wishlist, prêts et papiers d'identité.

## Fonctionnalités

- Bibliothèque (scan ISBN). — **Livré** ([ADR 0034](../decisions/0034-inventaire.md)) : scan du code-barres à la caméra (iPhone ou Mac) ou ISBN tapé ; fiche et couverture lues chez Open Library, fiche à la main sinon ; état de lecture, note, dates, étagère ; les livres lus comptent pour le Hall of Fame. Depuis le 9 décembre 2026 ([évolution](../evolutions/2026-12-09-c-biblio-doublons-au-scan.md)), un livre déjà là sans ISBN (importé de Notion, saisi à la main) de même titre est proposé au scan : « c'est ce livre-ci ? » ; oui, l'ISBN complète sa fiche ; non, un nouveau livre est créé.
- Objets et outils avec garantie et valeur pour l'assurance. — **Livré** : pièce, catégorie, marque, modèle, numéro de série, prix, valeur, garantie, photo ; facture reliée (coffre ou Paperless) ; achat relié (Actual) ; page pour l'assurance par pièce, imprimable en PDF. Lot 20 : les commandes de l'export Amazon attendent un tri dans Réglages › Exports ; « + Inventaire » crée l'objet (date, prix en euros, garantie légale de deux ans).
- Collections, wishlist. — **Livré** : collection libre sur chaque objet (filtre) ; wishlist avec prix, priorité et lien, « Je l'ai » qui crée l'objet.
- Prêts d'objets. — **Livré** : livre ou objet, prêté ou emprunté, à une fiche du CRM ou à un nom ; tâche de rappel à la date de retour ; « C'est rendu » ; historique.
- Papiers d'identité et leurs échéances. — **Livré** : ils restent dans le coffre chiffré (Documents, catégorie « identité », rappel d'échéance) ; l'Inventaire les montre et renvoie vers le coffre.

### Bibliothèque en 3D (lot 12, [ADR 0039](../decisions/0039-bibliotheque-3d.md))

- Chaque livre a son emplacement dans un meuble, dans les deux maisons. — **Livré** : meuble › étagère › rang, une place « Chez moi » (aujourd'hui) et une place prévue au Homestead ; la fiche d'un livre dit les deux.
- Le logement d'aujourd'hui en 3D. — **Livré** : Maison › Plan 3D, le même atelier que le Homestead (logement, niveaux, pièces, meubles), sans relief, réseaux ni planification.
- Des meubles à vraies mesures. — **Livré** : découpe en colonnes × étagères (cm), place prise calculée (épaisseur d'après les pages), alerte quand une étagère déborde ou qu'un livre est trop haut.
- Une digitalisation 3D de la bibliothèque. — **Livré** : un meuble vu de près, avec le dos de chaque livre (couleur de la couverture, épaisseur, hauteur d'après la reliure, titre) ; la même chose en liste ; dans le plan, la face avant des meubles montre leurs livres.
- Pré-trier. — **Livré** : genre proposé par Open Library, ou par Claude si c'est flou, validé par Alex ; rangement proposé par genre (aperçu, puis « Appliquer ») ; étagère marquée d'un genre.
- Ranger vite. — **Livré** : scanner une étagère de gauche à droite (chaque livre se pose au bout) ; glisser un dos dans la vue 3D ; déplacer vers une étagère et un rang ; ranger un livre « à ranger » d'un menu.

### Objets dans les meubles et déménagement (lot 12B, [ADR 0040](../decisions/0040-objets-meubles-demenagement.md))

- L'inventaire divisé en catégories (art, antiquité, utilitaire…). — **Livré** : deux niveaux (Antiquité › Horlogerie, Art › Peinture, Utilitaire › Cuisine), modifiables (ajouter, renommer, ordonner, retirer sans perdre d'objet) ; filtre par catégorie (sous-catégories comprises).
- Les objets rangés comme les livres. — **Livré** : mesures (cm) et « fragile » sur la fiche ; un objet se pose sur une étagère ou un dessus (sa largeur compte), depuis sa fiche ou la bibliothèque ; il apparaît en 3D (sa photo en façade) ; le pré-tri ne le déplace jamais.
- Des meubles qui ne sont pas des bibliothèques. — **Livré** : forme d'un meuble (commode, table, siège, lit) ; une table n'a que son dessus ; un meuble peut être un objet de l'inventaire (la commode Louis XV, sa valeur et sa facture), chez moi et au Homestead.
- Le plan de déménagement. — **Livré** : carton par carton, d'un meuble d'aujourd'hui à un meuble du Homestead, dans l'ordre d'arrivée ; fragiles emballés seuls ; objets trop grands à part ; meubles qui déménagent ; ce qui n'a pas de place prévue ; étiquettes imprimables.
- Les bandes dessinées (séries et tomes, tomes manquants, scénariste et dessinateur, catalogue de la BnF, rayon à part). — **Lot 12C**.
- Des meubles plus détaillés (scan 3D à l'iPhone, modèle proposé d'après une photo). — **Lot 12D**.

### Wishlist au format Notion (30/12/2026)

- Cartes ; cinq priorités aux mots d'Alex (plus « Pourquoi pas ») ; plusieurs catégories par envie ; vues « Par priorité », « Par catégorie », « Obtenues » ; ajout et modification dans une fenêtre.
- L'import Notion garde chaque priorité et toutes les catégories ; rejoué, il remet au format les envies jamais retouchées.
- Détail : `docs/evolutions/2026-12-30-f-wishlist-format-notion.md`.

### Onglets (30/12/2026)

- Les livres vivent dans **Bibliothèque** : recherche et filtre par état en haut (pour les deux maisons), bouton « + Ajouter un livre » qui ouvre l'ajout dans une fenêtre, « Tous les livres » en bas de page. `/inventaire/livres` y mène ; les fiches gardent leur adresse.
- **Objets** a trois sous-onglets : Objets, Prêts, Pour l'assurance.
- Détail : `docs/evolutions/2026-12-30-e-inventaire-onglets.md`.

### Consommables (30/12/2026)

- Onglet « Consommables » : stock, seuil d'alerte par article, « J'en entame un » (-1), « Racheté : +1 », une notification par passage sous le seuil. Les médicaments d'un traitement restent dans Santé.
- Lien avec les courses ([ADR 0080](../decisions/0080-listes-de-courses-par-magasin.md)) : sous le seuil, l'article arrive dans la liste de courses, sans magasin ; « Courses finies » le remet en stock ; racheté d'ici, la ligne posée par SYLAS s'en va.
- Détail : `docs/evolutions/2026-12-30-g-consommables.md`.
- QR code (30/12/2026) : une page par consommable, que son QR code ouvre ; scanner n'enlève rien, le bouton retire 1 ; feuille d'étiquettes à imprimer. Détail : `docs/evolutions/2026-12-30-l-consommables-qr.md`.
- Bouton physique (30/12/2026) : jeton de portée « Consommables », `POST /api/capture/consommable` ; retire 1, rien d'autre ; double appui ignoré 5 secondes. Mode d'emploi : `docs/runbooks/bouton-consommable.md`.

### Un onglet par logement (30/12/2026)

- Onglet « Logements » : un sous-onglet par logement utilisé (« Chez moi », Homestead, biens de Finances cochés « J'utilise ce logement »), avec les objets et consommables qui y sont rangés ; « Rangé dans » sur les fiches ; « Tout ranger ici ».
- Détail : `docs/evolutions/2026-12-30-h-inventaire-logements.md`.

### Ticket d'achat lu (30/12/2026)

- Sur la fiche d'un objet, « Remplir la fiche » fait lire par Claude le ticket ou la facture en PDF relié à l'objet, et remplit les champs vides (date d'achat, prix, marque, modèle, numéro de série, fin de garantie). Une photo n'est pas lue. Détail : ADR 0052 (mise à jour du 30/12) et `docs/evolutions/2026-12-30-i-ticket-d-achat.md`.

### Wishlist par un lien, sans compte (30/12/2026)

- « Partager par un lien » : un lien secret, montré une fois ; le visiteur voit les envies et clique « Je le prends » ; les autres le voient, Alex jamais ; « Retirer », « Tout remettre à zéro ». Rien n'est ouvert sur Internet sans le geste d'Alex (runbook). ADR 0081, `docs/evolutions/2026-12-30-k-wishlist-par-un-lien.md`.

## Données et connecteurs

Open Library (fiche et couverture par l'ISBN, `SYLAS_OPENLIBRARY_URL`), Documents (coffre et Paperless), Finances (transactions d'Actual), CRM (fiches des personnes). Import Notion : « Library » (ou « My Library ») et « Wishlist » (`npm run import:notion -- --bibliotheque … --wishlist …`).

## Automatisations

| Automatisation   | Déclencheur → résultat                                                                                                                                                             | Lot | État  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| Fin de garantie  | Garantie qui finit dans moins de 30 jours → tâche une semaine avant, une fois par date                                                                                             | 8   | Livré |
| Prêts en retard  | Date de retour passée → notification une fois (sans titre ni nom), la tâche existe déjà                                                                                            | 8   | Livré |
| Genre des livres | Livre ajouté ou importé (et toutes les 15 minutes) → genre proposé d'après Open Library (ISBN seul), sinon par Claude Haiku (titre et auteurs seulement, sans outil) ; Alex valide | 12  | Livré |

Seule « Genre des livres » demande quelque chose à Claude (usage « genres »).

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `book` (Livre), `object` (Objet), `wish` (Envie).

## Liens avec les autres modules

Documents (factures, papiers d'identité), Finances (achat relié), CRM (prêts), Sport (un vélo ou des chaussures reliés à un objet, kilomètres affichés sur sa fiche : plan unique 39), Tâches (rappels de prêt et de garantie), Hall of Fame (livres lus), Cockpit (lectures, prêts, garanties).

## Notes

Papiers d'identité : champs chiffrés (coffre), jamais envoyés à Claude. Depuis le lot 12, seuls le titre et les auteurs d'un livre au genre flou partent chez Claude ; rien d'autre de l'inventaire.

Lot 12 — tables : `furniture_shelves`, `placements`, `home_plan` ; `books` gagne genre, proposition, sujets, reliure, mesures et couleur du dos ; `homestead_parts` gagne `site` et la sorte `furniture` (migration 0028). Événements : `inventory.shelves_changed`, `inventory.placement_changed`, `inventory.genre_proposed`, `inventory.genre_set`. Pages : `/inventaire/bibliotheque`, `/inventaire/bibliotheque/meuble/[id]`, `/maison/plan`. Routes : `/api/inventaire/rangement` (POST, DELETE), `/scan`, `/proposition`, `/appliquer`, `/api/inventaire/etageres/[id]`, `/api/inventaire/livres/genres`, `/api/inventaire/livres/couleurs`, `/api/homestead/plan/parties/[id]/etageres`, `/api/maison/plan`. Tests : `tests/unit/library.test.ts`, `tests/integration/library.integration.ts`, parcours E2E « lot-12 ».

Lot 12B — table : `object_categories` ; `inventory_objects` gagne `category_id`, mesures et `fragile` ; `homestead_parts` gagne `furniture_style` et `object_id` (migration 0029). Événement : `inventory.categories_changed`. Page : `/inventaire/demenagement`. Routes : `/api/inventaire/categories` (POST), `/api/inventaire/categories/[id]` (PATCH, DELETE). Tests : `tests/unit/objects-moving.test.ts`, `tests/integration/objects-moving.integration.ts`, parcours E2E « lot-12b ».

Lot 16 — les proches à qui Alex ouvre l'espace « Livres » parcourent la bibliothèque (sans les envies, les notes, la note, l'état de lecture ni le nom de qui a un livre prêté) et peuvent demander un livre : une tâche « à trier » naît chez Alex (table `member_book_requests`, migration 0037).

## Points ouverts

- Pas de recherche de livre par titre chez Open Library : l'ISBN est sans ambiguïté, le titre non.
- Pas de suivi de prix des envies : les boutiques l'interdisent souvent.
- Les étagères d'un meuble ont toutes la même hauteur à la création ; la hauteur d'une étagère se change à part (beaux livres). Redimensionner le meuble remet les hauteurs égales.

## Contrat du module

Détail technique : [src/domains/inventory/README.md](../../src/domains/inventory/README.md).

- **Tables** (migration 0024) : `books`, `inventory_objects`, `wishes`, `loans` ; nouvelle mesure `books` pour les objectifs du Hall of Fame.
- **Événements émis** : `inventory.book_added`, `inventory.book_status`, `inventory.object_saved`, `inventory.image_changed`, `inventory.wish_saved`, `inventory.wish_obtained`, `inventory.loan_opened`, `inventory.loan_closed`, `inventory.loan_overdue`, `inventory.warranty_reminded`, `import.notion_inventory_completed`, plus `item.*` et `link.*`.
- **Événements écoutés** : aucun (les deux règles sont planifiées).
- **Écrans** : `/inventaire`, `/inventaire/livres` (+ `/[id]`), `/inventaire/objets` (+ `/[id]`), `/inventaire/wishlist`, `/inventaire/prets`, `/inventaire/assurance`, panneau « Inventaire » du cockpit.
- **Routes** : `/api/inventaire/livres` (+ `/isbn`, `/[id]`, `/[id]/couverture`), `/api/inventaire/objets` (+ `/[id]`, `/[id]/photo`, `/[id]/documents`, `/[id]/documents/[documentId]`, `/[id]/achat`, `/[id]/achat/[transactionId]`), `/api/inventaire/envies` (+ `/[id]`, `/[id]/obtenue`), `/api/inventaire/prets` (+ `/[id]/retour`).
- **Tests** : `tests/unit/inventaire.test.ts`, `tests/integration/inventaire.integration.ts`, parcours E2E « lot-8 » (fausse Open Library : `tests/support/fake-openlibrary.ts`).
