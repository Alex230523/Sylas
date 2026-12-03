# 0034 — Inventaire : l'ISBN chez Open Library, le scan dans le navigateur, la liste pour l'assurance imprimée

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 08

## Contexte

Le module Inventaire tient la bibliothèque d'Alex, ses objets (outils, électronique, meubles…) avec leur valeur et leur garantie, sa wishlist, ses prêts, et rappelle ses papiers d'identité. Dans Notion, la bibliothèque vit dans une base « Library » à plusieurs sources de données (livres, auteurs, genres, notes) et dans une base plus simple « My Library » ; la wishlist dans une base « Wishlist » (nom, prix, priorité, catégorie, lien).

Alex a choisi au lancement du lot : le **scan du code-barres à la caméra** avec la saisie de l'ISBN en secours ; l'import Notion de **Library et Wishlist** ; pour l'assurance, **une liste par pièce et son export PDF** ; pour les prêts, **une tâche de rappel reliée à la fiche du contact**.

## Décision

- **Livres** (`books`, élément `book`) : ISBN-13 unique (un ISBN-10 est converti, la clé de contrôle vérifiée), auteurs, éditeur, année, pages, format (papier, numérique, audio), état (wishlist, à lire, en cours, lu, abandonné), note de 1 à 5, dates de lecture, étagère. Passer à « en cours » pose la date de début ; passer à « lu » pose la date de fin (si elles manquent). Les livres lus avec une date de fin comptent pour le Hall of Fame (récap de l'année et objectif « Livres lus », lot 6).
- **Fiche par l'ISBN** : SYLAS demande à **Open Library** (`/api/books?bibkeys=ISBN:…`, service public sans clé) le titre, les auteurs, l'éditeur, l'année et les pages, puis la couverture. On n'y envoie **que l'ISBN**, depuis le serveur. La couverture est **rangée en base** (500 Ko au plus, JPEG, PNG ou WebP vérifiés sur leurs octets) : la bibliothèque s'affiche sans dépendre d'Open Library, et le navigateur ne contacte jamais un site extérieur. Les redirections ne sont suivies (3 au plus) que vers Open Library ou archive.org en https. Open Library absent, en panne ou coupé (`SYLAS_OPENLIBRARY_URL=off`) : l'écran ouvre la fiche à remplir à la main, ISBN déjà rempli. Un ISBN déjà présent rend le livre existant : scanner deux fois ne fait pas de doublon.
- **Scan à la caméra** dans la page, avec ZXing (`@zxing/browser` 0.2.1, `@zxing/library` 0.23.0, chargés seulement au clic) : seuls les codes EAN-13 commençant par 978 ou 979 (un livre) sont retenus. `Permissions-Policy: camera=(self)` autorise la caméra pour SYLAS seul. L'image ne quitte pas l'appareil : seul l'ISBN lu est envoyé au serveur.
- **Objets** (`inventory_objects`, élément `object`) : catégorie (liste fermée), pièce, collection, marque, modèle, numéro de série, quantité, date et prix d'achat, valeur pour l'assurance, fin de garantie, photo (5 Mo au plus, vérifiée sur ses octets, rangée en base). La **facture** est un document du coffre ou de Paperless (lot 3) relié par un lien `attached_to` ; l'**achat** une transaction d'Actual (lot 4) reliée par `paid_by`, SYLAS proposant celles de ±30 jours autour de la date d'achat dont le montant est à 10 % près.
- **Wishlist** (`wishes`, élément `wish`) : prix, adresse web (http/https seulement), priorité, catégorie. « Je l'ai » la marque obtenue et, au choix, crée l'objet (prix et date repris), relié à l'envie (`created_from`).
- **Prêts** (`loans`) : un livre ou un objet, prêté ou emprunté, à une **fiche du CRM** ou à un nom tapé, avec une date de retour facultative. Avec une date, une **tâche** « Récupérer « … » chez … » (ou « Rendre … ») est créée, reliée à l'objet et à la personne ; « C'est rendu » la coche. Un seul prêt ouvert par objet (index unique).
- **Deux règles** (worker) : « Fin de garantie » (chaque matin, 8 h 25) crée une tâche une semaine avant la fin d'une garantie qui finit dans moins de 30 jours, une seule fois par date de fin ; « Prêts en retard » (chaque soir, 18 h 05) notifie une fois par date de retour passée, **sans titre ni nom** dans la notification (elle peut s'afficher sur l'écran verrouillé de l'iPhone).
- **Assurance** : une **page imprimable** (objets par pièce, photo, marque, modèle, numéro de série, date d'achat, valeur, totaux) ; « Imprimer ou enregistrer en PDF » ouvre l'impression du navigateur, qui sait enregistrer en PDF. Pas de bibliothèque PDF côté serveur.
- **Papiers d'identité** : ils restent dans le **coffre chiffré** des Documents (lot 3, catégorie « identité », échéances et rappel déjà gérés). L'Inventaire les montre (titre et échéance) et renvoie vers le coffre ; aucune table en plus, rien envoyé à Claude.
- **Import Notion** (`--bibliotheque`, `--wishlist`) : même méthode que les lots précédents (ADR 0016), essai puis écriture rejouable. Seule la source de données des livres est lue (celle qui a un état et des auteurs, pages ou format) ; les auteurs et genres en relation sont lus par leur titre. Les images de Notion ne sont pas reprises (leurs adresses expirent). Une valeur inconnue est signalée, jamais inventée.
- **Modifications partielles** : les schémas de modification sont faits par `patchOf` (`src/lib/patch.ts`), qui retire les valeurs par défaut des schémas de création ; un PATCH ne remet jamais un champ absent à sa valeur par défaut.
- Les événements `inventory.*` ne portent ni titre, ni nom, ni prix, ni numéro de série.

## Conséquences

- Un livre absent d'Open Library (édition rare, ISBN mal imprimé) se remplit à la main ; la fiche reste modifiable.
- La couverture n'est pas mise à jour si Open Library la change : on peut la remplacer à la main.
- Deux dépendances de plus côté navigateur (ZXing), chargées seulement quand Alex ouvre la caméra.
- La page pour l'assurance dépend de l'impression du navigateur : le rendu PDF est celui de Safari ou de Chrome, pas un gabarit maison.

## Alternatives écartées

- **Google Books** : demande une clé, et envoie les recherches à Google.
- **Afficher les couvertures depuis Open Library** : chaque visite de la bibliothèque contacterait un site extérieur depuis le navigateur.
- **`BarcodeDetector` du navigateur** : absent de Safari sur iPhone, qui est l'appareil du scan.
- **Une bibliothèque PDF côté serveur** (pdfkit, Puppeteer) : une dépendance lourde pour une liste qu'Alex imprime deux fois par an.
- **Une table « papiers d'identité » dans l'Inventaire** : doublon du coffre, qui chiffre déjà et rappelle les échéances.
