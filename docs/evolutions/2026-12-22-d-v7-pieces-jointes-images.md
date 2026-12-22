# 2026-12-22 — D — Communication V7, étape 07B (fin) : pièces jointes et images du texte (M11, 11.2 capacité 8)

Dernière partie de l'étape 07B du chantier [Communication V7](../communication/README.md), après l'éditeur enrichi
(07B, 1) et les réponses et transferts (07B, 2).

## Ce qui change pour Alex

- **« Joindre un fichier »** dans la barre du bas de la fenêtre de rédaction (plusieurs fichiers d'un coup). Chaque
  pièce s'affiche avec son nom, sa taille et « Retirer ». La fenêtre dit ce que le compte accepte : 18 Mo en tout chez
  Gmail ; 3 Mo par fichier et 18 Mo en tout chez Outlook (au-delà, Microsoft demande un envoi en plusieurs morceaux que
  SYLAS ne fait pas encore). Un fichier trop gros est refusé avec sa raison, au dépôt puis à l'envoi (si le compte a
  changé entre-temps).
- **Images dans le texte** : « Plus d'outils › Image » ou la commande « /image ». L'image se dépose dans le brouillon ;
  une fois sélectionnée, on règle son texte alternatif (le curseur y va tout de suite), sa largeur (40 à 600 px, la
  hauteur suit) et son alignement, ou on la retire. Dans le mail envoyé, elle s'adapte à la largeur d'un téléphone ;
  elle voyage dans le mail lui-même, jamais par une adresse publique. Formats : PNG, JPEG, GIF, WebP (5 Mo au plus).
  Une image sans texte alternatif est signalée avant l'envoi.
- **Transférer** reprend maintenant les pièces jointes du mail d'origine (« du mail transféré ») ; on peut les retirer,
  et le contrôle avant envoi le rappelle. Elles sont relues chez le fournisseur au moment de l'envoi, pas recopiées
  dans SYLAS ; si le fournisseur ne les a plus, l'envoi s'arrête et le dit au lieu de partir sans elles.
- Le contrôle « pièce jointe annoncée » compte maintenant les vraies pièces.
- **L'aperçu** montre les images (aussi dans le cadre isolé) et liste les pièces jointes, nom et taille ; la version
  texte écrit « [Image : texte alternatif] ».
- **Compte texte seul** : les images partent en pièces jointes, et l'écran le dit avant l'envoi.
- **La barre de mise en forme passe en bas de la fenêtre**, avec Envoyer et Joindre (comme le demande le cahier : « barre
  inférieure avec Envoyer, joindre, mise en forme »). Elle ne flotte plus au-dessus du texte qui défile, et « Annuler la
  dernière action » y prend place.

## Technique

- Migration additive `202612221117_mails_pieces_jointes.sql` : table `mail_draft_attachments` (contenu chiffré par
  `encryptBytes`, contexte propre à la ligne ; nom lisible comme celui des pièces des mails reçus ; pièce reprise par
  référence au mail d'origine, sans contenu).
- `draft-attachments.ts` : dépôt (type lu dans les octets pour les images et le PDF, jamais de SVG, nom nettoyé),
  limites par compte, retrait, lecture, références d'un transfert, pièces à envoyer.
- `compose-doc.ts` : bloc `image` (pièce inline par identifiant, largeur, alignement, texte alternatif), rendu HTML
  `cid:` (ou `data:` pour l'aperçu), rendu texte, contrôle du texte alternatif. `send-format.ts` : ce que le texte seul
  change aux images.
- `mime.ts` : multipart/mixed (pièces) autour de multipart/related (images) autour de multipart/alternative ; noms de
  fichiers accentués en RFC 2231.
- `outbox.ts` : contenu des pièces au moment d'envoyer (déchiffré, ou relu chez le fournisseur pour un transfert),
  images non citées laissées de côté, pièces effacées de SYLAS une fois le mail parti (et à la suppression du
  brouillon). Gmail : un seul message MIME. Outlook : `fileAttachment` posés sur le brouillon (Content-ID pour une
  image), sans reposer ceux déjà présents après une réponse perdue.
- Actions `mail.compose.attach` et `mail.compose.detach` (validation d'Alex pour un agent) ; routes
  `POST /api/mails/redaction/:id/pieces`, `GET …/pieces/:pid` (Alex seul, `nosniff`, `sandbox`, sans cache partagé),
  `POST …/pieces/:pid/supprimer`.
- Écran : `image-block.tsx`, liste des pièces et aperçu des images (`composer-extras.tsx`), barre de mise en forme
  rendue dans la barre du bas (portail), fenêtre en colonne flexible.
- Tests : `mail-attachments.test.ts` (7), `mails-redaction.integration.ts` (15 : pièces chez le faux Gmail et le faux
  Graph, image citée, transfert avec pièce d'origine, pièce introuvable), `v7-mails-reponses.spec.ts` (4).

## Limites

- Outlook : 3 Mo par fichier tant que l'envoi en plusieurs morceaux (session d'envoi Graph) n'est pas fait.
- Pas de glisser-déposer d'un fichier dans la fenêtre, ni de collage d'image depuis le presse-papiers.
- Le redimensionnement se fait par la largeur (curseur) ; pas de poignée sur l'image.
- Vérifié sur les connecteurs simulés ; rendu des images et des pièces dans Gmail web, Apple Mail et Outlook réels à
  essayer sur un envoi à soi-même.

## Ce qui reste (étape 07)

- 07C : signatures selon le destinataire et le fil ; historique des versions.
- 07D : assistant de rédaction commun (M10) et réponses Messages (MSG9).
