# Messages simplifiés : icônes, sourdine, une ligne par conversation

- **Date** : 1er janvier 2027
- **Branche** : `claude/messages-simplifies`, partie de `main` à `038c4de6`
- **Demande d'Alex** : « En général Messages est extrêmement fourni et chargé, essayer de simplifier ça. » Maquette « À valider · Messages simplifiés » validée (« Je valide continue »), avec la flèche de réponse ajoutée ensuite. Règle : aucune fonction retirée.

## Ce qui change

1. **L'en-tête d'une conversation en icônes** (`src/components/messages/tool-icons.tsx`) : favori (l'étoile se remplit), chercher (la loupe ouvre le champ), épingler, marquer tout le fil lu, sourdine, et « ⋯ Plus d'actions ». Derrière « Plus d'actions » : Marquer non lu, Archiver, Traduire ce fil, Rattraper, Filtrer, Galerie, Infos. Chaque icône garde un nom lisible et une cible de 44 px. À la fermeture d'une fenêtre ouverte depuis « Plus d'actions », le focus revient sur ce bouton.
2. **« Contact, contexte et échéance » en haut**, en un bouton ; sans fiche reliée il s'appelle « Relier à une fiche, contexte et échéance ».
3. **Sourdine**, l'inverse d'un favori (migration `202701011243_messages_sourdine`, colonne `message_threads.muted_at`, réglage `muted` de `messages.thread.flag`) : la conversation reste lisible, sous « En sourdine » dans le menu, mais n'entre plus dans « Derniers messages reçus », « à répondre » d'Aujourd'hui, les alertes (elle ne sonne jamais), les compteurs du menu, « SYLAS propose » ni les promesses et changements.
4. **Derniers messages reçus, une ligne par conversation** : le dernier extrait, puis une flèche « Répondre ici » (le même éditeur que dans la conversation, avec le même brouillon, ouvert sous la ligne), « Ouvrir le fil » et « ✓ Lu ». « Lu » marque le lot lu et retire la ligne ; une conversation dont tout le lot est lu n'est plus montrée d'office, et « Afficher aussi les conversations déjà lues » la remontre. Les demandes, changements et décisions restent visibles ; les autres extraits se déplient. La période, « Revoir le résumé précédent », « Actualiser » et l'explication sont rangés sous « Période et options ».

5. **« Traduire » sous un message** : un message reçu dans une langue étrangère reconnue (néerlandais, anglais, allemand) porte un petit bouton « Traduire » sous sa bulle, quand le traducteur local est installé. Une langue incertaine (message court ou mêlé) garde « Traduire » dans les actions du message, comme avant.

## À savoir

- « Lu » s'appuie sur l'état de lecture : une conversation lue en l'ouvrant sort aussi du résumé.
- Les essais qui cliquaient « Infos », « Rattraper », « Galerie », « Filtrer » ou « Archiver » passent par `tests/support/messages-actions.ts` (`moreAction`).

## Tests

- Unitaires : `tests/unit/messages-menu.test.ts` (sourdine : vues et compteurs).
- Intégration : `tests/integration/messages-resume.integration.ts` (carte lue ; sourdine hors du résumé et d'« à répondre », événement).
- Bout en bout : `v7-messages.spec.ts` (icônes, loupe, focus, sourdine), `v7-messages-resume.spec.ts` (réponse sur place, « Lu », sourdine), et les parcours adaptés à « Plus d'actions ».

## Reste de la maquette (non fait ici)

- « Transcrire » sous un vocal : rien à ajouter, un vocal est déjà transcrit tout seul quand le moteur local est installé, avec « Réessayer » en cas d'échec.
- Photos et vidéos affichées directement dans la conversation ouverte, sans « Demander » (demande une relève du Mac qui les prend d'avance).
- La PR #383 (autre session, photos des contacts dans les groupes) touche les mêmes fichiers : celle des deux fusionnée en second aura de petits conflits à régler.
