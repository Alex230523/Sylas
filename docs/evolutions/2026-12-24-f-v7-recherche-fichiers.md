# 2026-12-24 — F — Communication V7, étape 12B : chercher un fichier partout, ranger une pièce

Deuxième partie du reste de MSG9 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- **Rechercher › Chercher un fichier** (aussi dans ⌘K) : les pièces jointes des mails, celles des messages et les documents, dans
  une seule liste. Filtres : nom ou texte, personne (« moi » pour ce qui est parti de lui), lieu, type, projet, dates.
- Un fichier reçu par mail et par WhatsApp, puis rangé, apparaît **une fois**, avec ses trois sources.
- Dans une conversation ou dans cette liste, **« Ranger… »** classe une photo ou un PDF dans Documents : titre, catégorie et projet
  sont proposés, rien n'est enregistré avant « Ranger au coffre ». Un fichier déjà rangé à l'identique est signalé.

## Choix

- Une page de filtres, pas un dialogue ; aucun appel à une IA.
- « Même fichier » à l'écran : même nom et même taille. Au moment de ranger : mêmes octets.
- Une pièce de conversation va toujours au coffre chiffré, jamais dans Paperless.
- Jamais cherchés : papiers d'identité et de santé, conversations privées ou exclues, indésirables, corbeille.

## Technique

- `src/domains/search/files.ts`, `file-kinds.ts` (pur), `src/domains/messages/media-filing.ts`, action `messages.media.file` (fermée
  aux agents), route `/api/messages/medias/<id>/rangement`. Aucune migration, aucune dépendance.
- Tests : `search-file-kinds.test.ts` (2), `recherche-fichiers.integration.ts` (4), `v7-fichiers.spec.ts` (4).

## Ce qui reste

- Le contenu des pièces jointes n'est pas cherché ; au plus 5 000 pièces récentes par source, et la page le dit.
- « Ranger » sur une pièce de **mail** garde son fonctionnement d'avant : ni titre ni projet demandés.
- Slack ne donne que des noms de fichiers. Non vérifié avec de vrais comptes.
- Transcription, traduction, changements de programme, promesses, décisions du groupe.

## Tests rendus fiables au passage

- `v7-messages-alertes` : le geste du bord déclenchait parfois la « page précédente » de Chrome, et un défilement laissait la ligne
  sous la barre du bas (le doigt touchait « + »). Le test vérifie maintenant que la page est active et que le doigt touche la ligne.
- `v7-mails-regles` : la barre « Annuler » d'un geste précédent (20 s) recevait le clic. Le test attend celle du geste en cours.
- Aucune vérification retirée, aucun changement dans l'application.
