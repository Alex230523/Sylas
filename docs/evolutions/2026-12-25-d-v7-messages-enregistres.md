# 2026-12-25 — D — Communication V7, étape 15A : retrouver un message

MSG5 et MSG7 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- **Enregistrer** un message (« ⋯ » à côté de la bulle) et le retrouver dans **Messages › Messages enregistrés** : recherche,
  plateforme, retour au message exact.
- **Citations** : une réponse montre qui et quoi elle cite ; un clic y mène, « Revenir à la réponse » ramène.
- **Filtrer** un groupe : réponses à toi, fichiers, décisions, dates ou échéances, une personne.
- **Infos → Projets** : une conversation peut servir plusieurs projets. Elle apparaît dans chacun et compte une fois.

## Choix

- Un message enregistré est un repère, pas une copie. Supprimé à la source, son texte disparaît aussi et la liste le dit. D'une
  conversation privée, seul le lien se montre ; d'une conversation exclue, rien.
- Le projet principal reste où il était (« Contact, contexte et échéance ») : lui seul décide des alertes et du rangement.
- La relève ne transmet ni les mentions, ni les administrateurs, ni les sondages. L'écran le dit au lieu d'afficher « aucun ».
- Aucune IA, aucun message lu ou envoyé vers la source.

## Corrigé au passage

- Un lien interne vers un message précis (recherche, promesses) n'allait pas jusqu'à lui : l'adresse était lue trop tôt.
- Un lien vers une conversation au-delà des 200 plus récentes n'ouvrait rien.

## Technique

- Migration `202612251140_messages_enregistres_projets.sql` : deux tables, rien de modifié. Actions `messages.entry.save` et
  `messages.thread.projects`, fermées aux agents. Aucune dépendance.
- Tests : `messages-enregistres.integration.ts`, `v7-messages-enregistres.spec.ts`.

## Ce qui reste

- Slack n'a pas encore d'écran de conversation : ses messages ne s'enregistrent pas. Un message à plus de 2 000 en arrière ne
  s'affiche pas depuis un lien. Relève fictive seulement : le vrai Beeper n'a pas été essayé.
