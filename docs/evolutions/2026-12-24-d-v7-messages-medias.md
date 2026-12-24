# 2026-12-24 — D — Communication V7, étape 12A : photos, vocaux et fichiers des conversations

Première partie du reste de MSG9 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- Dans une conversation, « Afficher la photo », « Écouter », « Charger la vidéo » ou « Demander le fichier » : le Mac va chercher
  ce fichier-là dans Beeper, il s'affiche dans la bulle et peut se télécharger. Rien ne vient sans être demandé.
- Un vocal se lit à 1×, 1,25×, 1,5× ou 2×, sans perdre sa place.
- **Galerie** : Photos, Vidéos, Documents, Liens et Vocaux de la conversation, avec un texte, un auteur et des dates. « Voir dans
  la conversation » ramène au message, 2 000 messages en arrière au plus.
- Quand un fichier ne vient pas, SYLAS dit pourquoi : expiré, introuvable, plus de 20 Mo, Mac éteint, agent à mettre à jour.
- Un fichier reste sept jours dans SYLAS, chiffré, puis s'efface. Il se redemande.

## Technique

- Migration additive `202612241209_messages_medias.sql` : table `message_media_files`, index des messages avec pièce.
- Relève 2.2 (`push_media`), lecture seule dans Beeper (`/v1/assets/serve`) ; détails dans son
  [mode d'emploi](../../mac/messages/automatique/README.md).
- `medias.ts`, `media-format.ts` (pur), actions `messages.media.*`, routes `/api/messages/medias`, `/api/messages/fils/<id>/galerie`
  et `/api/capture/messages/medias`.
- Tests : Python 57, `messages-media-format.test.ts` (3), `messages-medias.integration.ts` (5), `v7-messages-medias.spec.ts` (6, vrai
  programme du Mac et faux Beeper).

## Ce qui reste

- **Alex** : `agent.py update` sur le Mac après le déploiement.
- Non vérifié : le vrai Beeper, un vocal WhatsApp (Ogg Opus) dans Safari sur iPhone.
- Transcription, recherche de fichiers dans Mails, Messages et Documents à la fois, traduction, classement dans Documents.
