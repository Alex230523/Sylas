# Recette du lot 08 — Inventaire

## 1. Vérifié automatiquement (3 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing), branche `lot-08-inventaire` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                                                                                                                                                                                                                  |
| Tests unitaires                           | `npm test`                                            | 30 fichiers, 304 tests réussis (14 nouveaux : ISBN 10 → 13 et clés de contrôle, dates de lecture, état d'une garantie, totaux pour l'assurance, état d'un prêt, type d'une image d'après ses octets, libellés de Notion, lecture de la réponse d'Open Library, configuration d'Open Library)                                                                                                                  |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 31 fichiers, 323 tests réussis (9 nouveaux : `inventaire.integration.ts` contre une fausse Open Library et une fausse API Notion)                                                                                                                                                                                                                                                                               |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)             | Réussie ; 8 pages et 16 routes API ajoutées ; ZXing chargé seulement à l'ouverture de la caméra                                                                                                                                                                                                                                                                                                                |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 52 tests réussis (5 nouveaux parcours du lot 8) ; aucune violation WCAG 2.2 AA sur Livres, fiche d'un livre, Objets, fiche d'un objet, Prêts, Wishlist, Assurance, vue d'ensemble. Relevé et corrigé : dans les listes, le nom d'un livre ou d'un objet (lien sans soulignement) partageait sa ligne avec du texte (WCAG 1.4.1) ; il est maintenant seul sur sa ligne                                       |
| Données de démonstration                  | `npm run demo:seed` ×2                                | Quatre livres (lu, en cours, à lire, wishlist), cinq objets dans trois pièces (dont une garantie qui finit dans 20 jours), deux envies, un livre prêté et un objet prêté en retard (avec leurs tâches) ; la seconde exécution ne crée rien                                                                                                                                                                     |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Inventaire, Livres, fiche d'un livre, Objets, Wishlist, Prêts et Assurance conformes au design HUD ; sur iPhone (Inventaire, Livres), le bouton « Scanner le code-barres » et l'ISBN viennent en premier, les panneaux s'empilent                                                                                                                                                                             |
| Dépendances                               | `npm audit --omit=dev`                                | `@zxing/browser` 0.2.1 et `@zxing/library` 0.23.0 (voir la note du lot) ; 0 vulnérabilité dans ce qui part en production                                                                                                                                                                                                                                                                                      |
| Intégration continue (pull request n° 34) | GitHub Actions                                        | À relever sur la pull request                                                                                                                                                                                                                                                                                                                                                                                  |

Ce que les tests prouvent notamment :

- **Ajout par l'ISBN** : un ISBN-10 avec tirets donne la fiche de l'ISBN-13 ; titre, auteurs, éditeur, année, pages et couverture viennent d'Open Library (faux serveur), la couverture après une redirection ; **seul l'ISBN** est envoyé ; scanner deux fois le même livre n'en fait qu'un (l'écran le dit) ; un ISBN inconnu, une panne ou une recherche coupée ouvrent la fiche à la main, ISBN rempli ; un code qui n'est pas un ISBN est refusé ; une « couverture » qui n'est pas une image est refusée.
- **Lecture** : « en cours » pose la date de début, « lu » la date de fin ; une date de début après la fin est refusée ; un ISBN déjà pris par un autre livre est refusé ; une modification partielle (l'étagère seule) ne touche ni l'état, ni le format, ni les auteurs, ni la note.
- **Hall of Fame** : le livre lu compte dans le récap de l'année et fait avancer l'objectif « Livres lus ».
- **Objets** : prix et valeur en euros, recherche par marque, photo vérifiée sur ses octets (un PDF est refusé) ; facture du coffre reliée puis déliée ; l'achat d'Actual proposé (montant à 10 % près, date à ±30 jours) puis relié ; événements sans nom, prix ni numéro de série.
- **Wishlist** : « Je l'ai » crée l'objet avec le prix et la date du jour, relié à l'envie, une seule fois ; sans inventaire, rien n'est créé ; une adresse `javascript:` est refusée.
- **Prêts** : un prêt avec date crée la tâche « Récupérer « … » chez … » reliée à l'objet et à la fiche du CRM ; un second prêt du même objet est refusé ; « C'est rendu » coche la tâche ; un emprunt sans date n'a pas de tâche.
- **Règles** : « Prêts en retard » prévient **une fois**, sans titre ni nom dans la notification ; « Fin de garantie » crée la tâche une semaine avant la fin, une fois par date, et de nouveau si la date change.
- **Import Notion** (fausse API) : seule la source des livres d'une base à plusieurs sources est lue (pas celle des auteurs) ; l'auteur en relation est lu par son titre ; la date de lecture et l'état « Read » sont repris ; la priorité « Quand je serai riche » devient « un jour » ; un rejeu ne recrée rien.
- **Parcours** : livre ajouté par l'ISBN tapé (couverture affichée), doublon signalé, ISBN inconnu complété à la main, lecture et note ; objet avec photo, prêt avec rappel visible dans Tâches puis rendu (la tâche passe dans « Faites ») ; prêt en retard et notification ; envie devenue objet ; page pour l'assurance par pièce ; aucune violation WCAG 2.2 AA sur ces écrans.

Corrigé au passage, hors du lot 8 : les schémas de modification du Homestead (lot 7) remettaient les champs absents à leur valeur par défaut (un PATCH `{ notes }` sur un espace remettait son état à « idée ») ; la correction (`patchOf`) est dans la pull request du lot 7.

## Limites de cette vérification

- **Caméra** : le scan n'est pas automatisable ici (pas de caméra dans le navigateur de test) ; le décodage est celui de ZXing, à éprouver sur l'iPhone.
- **Open Library réel** : vérifié contre un faux serveur qui reproduit sa réponse ; la qualité des fiches (titres, auteurs) se juge sur de vrais livres.
- **Notion réel** : l'import est vérifié contre une fausse API qui reproduit la forme des bases d'Alex ; l'essai sur ses vraies bases dira les valeurs inconnues.
- **Impression** : le PDF de la page pour l'assurance est celui du navigateur ; il se regarde sur le Mac.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 07 validées ; lot 08 déployé ([mise à jour sur le NAS](../lots/LOT-08.md#mise-à-jour-sur-le-nas)) ; worker en marche.

### Livres

- [ ] Sur l'iPhone : Inventaire › Livres › « Scanner le code-barres » ; Safari demande la caméra, l'autoriser ; viser le code-barres au dos d'un vrai livre : la fiche s'ouvre avec la bonne couverture.
- [ ] Scanner le même livre : « Déjà dans la bibliothèque ».
- [ ] Un livre ancien sans code-barres : la fiche à la main.
- [ ] « Je commence », puis « Fini » : les dates se posent ; le Hall of Fame compte le livre.

### Objets et assurance

- [ ] Sur l'iPhone, un objet avec une photo prise sur place ; sur le Mac, sa facture reliée depuis le coffre ou Paperless, et son achat relié depuis Actual.
- [ ] Une garantie qui finit dans moins de 30 jours : le lendemain à 8 h 25, la tâche « Vérifier … avant la fin de garantie ».
- [ ] Inventaire › Assurance : « Imprimer ou enregistrer en PDF » sur le Mac ; le PDF est lisible en noir sur blanc, avec les photos.

### Prêts et wishlist

- [ ] Prêter un livre à une personne du CRM avec une date de retour : la tâche apparaît dans Tâches, reliée à la fiche de la personne ; « C'est rendu » la coche.
- [ ] Un prêt dont la date est passée : le soir (18 h 05), une notification sur l'iPhone sans titre ni nom ; le cockpit dit « 1 prêt en retard ».
- [ ] Une envie, puis « Je l'ai » : l'objet est dans l'inventaire avec son prix.

### Import Notion

- [ ] Essai sur les vraies bases « Library » et « Wishlist » ; les valeurs inconnues sont comprises ([runbook](../runbooks/importer-depuis-notion.md#bibliothèque-et-wishlist-lot-8)).
- [ ] `--appliquer` : livres et envies présents, livres lus avec leur date ; un second passage n'ajoute rien.

### Papiers d'identité

- [ ] Inventaire : les papiers du coffre (catégorie « identité ») apparaissent avec leur échéance ; le lien mène au coffre.

Signature d'Alex : ……………………… Date : ………………
