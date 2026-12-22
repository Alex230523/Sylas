# 2026-12-22 — A — Communication V7, étape 07A : fenêtre de rédaction et bouton cliquable (M11, 11.1)

Première partie de l'étape 07 du chantier [Communication V7](../communication/README.md). Le cahier demande de « livrer
d'abord le bouton de bout en bout » : c'est cette partie. Les 17 capacités, les signatures, les versions et
l'assistant suivent (07B à 07D).

## Ce qui change pour Alex

- **« Nouveau mail »** dans la colonne de la liste des Mails ouvre une fenêtre de rédaction en bas à droite
  (600 × 560, redimensionnable ; Réduire, Agrandir, Fermer). Sur téléphone, elle prend tout l'écran.
- **Plusieurs brouillons à la fois** : une fenêtre au premier plan, les autres en onglets en bas à droite (regroupés
  au-delà de trois). Ils restent ouverts quand on change de module et reviennent après un rechargement. « Fermer »
  garde le brouillon ; « Supprimer le brouillon » le supprime. La vue Brouillons liste les nouveaux mails en cours,
  avec « Reprendre ».
- Champs : De (le compte), À, Cc / Cci (dépliables), Objet, Projet (un projet existant seulement). Le brouillon
  s'enregistre de lui-même ; si une autre fenêtre l'a modifié entre-temps, rien n'est écrasé : l'écran le dit et
  propose « Garder ma version ».
- **Le bouton cliquable**, par trois chemins : taper « /bouton » sur une ligne puis Entrée, le + en marge d'un
  paragraphe, ou « Insérer un bouton » dans la barre du bas. Le panneau montre l'aperçu en direct ; le curseur est
  dans « Texte du bouton ». Destination : une adresse https:// complète, dont le domaine s'affiche ; « Copier » et
  « Tester le lien » ; un lien interne (réseau de la maison, Tailscale) est signalé. Plein ou contour, couleurs (avec
  alerte de contraste et « Utiliser une variante lisible »), alignement, taille, largeur.
- Un clic sur le bouton dans l'éditeur le sélectionne : Modifier, Tester le lien, Dupliquer, Monter, Descendre,
  Supprimer. Chaque bloc a sa poignée (glisser, ou flèches haut et bas au clavier). « Annuler la dernière action ».
- **Aperçu** : la version HTML telle qu'elle partira, à la largeur d'un ordinateur, d'un téléphone (390 px) ou d'un
  petit écran (320 px), et la version texte. Un aperçu ne prouve pas le rendu chez le destinataire : l'écran le dit.
- **Avant d'envoyer** : destinataire manquant, adresse mal écrite, message vide ou destination invalide bloquent ;
  objet vide, lien interne ou couleurs peu lisibles demandent « Corriger » ou « Poursuivre l'envoi ».
- **L'envoi** : le mail part dans la boîte d'envoi du compte, une seule fois, même après un double clic. Le
  destinataire reçoit un vrai lien : il fonctionne même si son logiciel retire les styles ou les images ; en texte
  brut, il lit « Confirmer ma présence — https://… ». Insérer un bouton ne crée aucun formulaire, et un clic n'est
  jamais une confirmation de participation.

## Technique

- Migration additive `202612212330_mails_redaction.sql` : `mail_drafts` accepte les nouveaux mails (`kind`,
  `connector_id`, `bcc_addresses`, `document` versionné, `revision`, `context_id`) ; les réponses d'avant restent en
  texte.
- `src/domains/mail/compose-doc.ts` (pur) : document, contrôles, rendus HTML et texte de la même révision.
- `src/domains/mail/compositions.ts` : enregistrer (à révision), envoyer (une fois), supprimer.
- Envoi : `outbox.ts` lit le document ; `mime.ts` produit un multipart/alternative (texte puis HTML) et la Cci pour
  Gmail ; Outlook reçoit un corps HTML dans un brouillon neuf (`createDraft`).
- Actions `mail.compose.save`, `mail.compose.send` (validation d'Alex pour un agent), `mail.compose.discard` ; routes
  `/api/mails/redaction` (GET de quoi ouvrir une fenêtre, POST enregistrer), `/[id]` (GET), `/[id]/envoyer`,
  `/[id]/supprimer`.
- Écran : `src/components/mail/composer/` (hôte posé dans la coquille des pages privées, fenêtre, éditeur de blocs,
  panneau du bouton, aperçu).
- Tests : `mail-compose-doc.test.ts` (10), `mails-redaction.integration.ts` (5, faux Gmail et faux Microsoft Graph),
  `v7-mails-redaction.spec.ts` (4).

## Clients testés et limites observées

- Vérifié sur les deux connecteurs **simulés** : multipart/alternative chez Gmail (partie texte, puis HTML), corps
  HTML chez Microsoft Graph (Outlook produit lui-même la version texte). Aucun vrai client de messagerie n'a été
  testé : Gmail web, Apple Mail et Outlook réels restent à vérifier sur un envoi à soi-même.
- Le bouton est un lien `<a>` en ligne (pas de table, pas d'image) : certains clients ignorent `border-radius` ou le
  remplissage ; il reste alors un lien coloré lisible.

## Ce qui reste (étape 07)

- 07B : les 15 autres capacités de l'éditeur (gras… tableaux, encadrés, citations, commandes /, glisser depuis la
  palette, images), les réponses et transferts dans la même fenêtre, le compte proposé selon le projet et les
  destinataires, les pièces jointes, les autres contrôles avant envoi (pièce jointe promise, prénom, jour / date,
  montant, réponse large).
- 07C : signatures selon le destinataire et le fil ; historique des versions.
- 07D : assistant de rédaction commun (M10) et réponses Messages (MSG9).
