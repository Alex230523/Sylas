# 2026-12-26 — H — Communication V7, étape 18B : envoyer une photo ou un fichier

MSG9 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- Dans Messages, l'éditeur gagne « Photo » et « Fichier » là où la relève du Mac sait les envoyer. Un par message, 20 Mo au plus, avec ou sans texte.
- « Photo » retire la position et les données de l'appareil. « Fichier » envoie tel quel, et l'écran le rappelle.
- Choisir n'envoie rien : la pièce attend dans le brouillon de cette conversation, même après un rechargement, sept jours au plus.
- Un échec dit maintenant pourquoi, aussi pour un texte seul.

Il faut la relève 2.3 (`agent.py update`) et l'écriture autorisée (`agent.py ecriture`). Sinon l'écran reste comme avant.

## Corrigé au passage

« Vérifier dans l'historique » pouvait annoncer un échec avant que la relève ait relu la conversation, et inviter à envoyer deux fois. Il attend désormais son passage suivant.

## Choix

- Une seule pièce par message : l'API de Beeper n'en accepte qu'une.
- Une relève plus ancienne ne reçoit jamais un envoi avec fichier : elle n'aurait envoyé que le texte.
- Une messagerie peut recompresser et renommer une photo. Sans preuve que c'est la même, SYLAS demande à Alex au lieu de deviner.
- Les octets s'effacent dès l'envoi confirmé. Pour revoir la photo, « Afficher la photo » la redemande.

## Limites

- Jamais essayé avec le vrai Beeper : le parcours est vérifié avec un faux. La forme des limites par messagerie vient de sa documentation.
- Une photo HEIC s'ouvre dans Safari ; ailleurs, « Fichier » l'envoie telle quelle.
- Ni mention, ni vocal enregistré ici, ni plusieurs photos d'un coup.

## Technique

- Migration additive `202612262040_messages_envoi_fichiers.sql` : table `message_out_files`, codes d'échec en plus.
- `src/domains/messages/outgoing-files.ts`, `compose.ts` (`settleMessageSend`, `fileEcho`), `outgoing-file.tsx`, `src/server/media-response.ts`.
- Relève 2.3 : `prepare_file`, `limits`, `download`, `put_asset` (`mac/messages/releve.py`).
