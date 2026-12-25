# 2026-12-25 — E — Communication V7, étape 15B : classer les conversations

MSG5 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- **Messages › liste** : trier (récentes, anciennes, nom, projet, catégorie, échéance) et regrouper (projet, catégorie, canal) en
  sections repliables. Le choix est gardé. « Filtres » propose le compte quand une plateforme en a plusieurs.
- **« Associer cette conversation à… »** : dans une conversation sans projet, SYLAS peut en proposer un, avec son motif.
- **Projet › Communication** remplace l'onglet Mails : mails, discussions et groupes, avec un lien vers chaque fil.

## Choix

- Motifs admis : le rôle déclaré de la personne ou sa fiche (conversation directe seulement), le nom du groupe, un projet nommé dans
  trois messages des 60 derniers jours. Le rôle d'un participant ne décide jamais d'un groupe.
- « Prêt » et « Volte » sont aussi des mots courants : un nom d'un seul mot ne compte qu'avec sa majuscule, hors début de phrase.
- Ignorer un projet, ou le retirer d'une conversation, vaut correction : il ne revient qu'avec un rôle plus récent ou dix messages de
  plus qui le nomment.
- Rien n'est lu d'une conversation privée ou exclue. Aucune IA. Une conversation n'est que dans une section, sa principale.

## Technique

- Migration `202612251304_messages_projets_ecartes.sql` : une table. Action `messages.thread.associate`, fermée aux agents.
- L'onglet d'un projet ne déchiffre que le nom des conversations, huit par sorte.
- Tests : `messages-classement.test.ts`, `messages-classement.integration.ts`, `v7-messages-classement.spec.ts`.

## Ce qui reste

- Seuils à ajuster sur de vraies conversations. Les messages Slack en attente restent dans Messages, pas dans l'onglet d'un projet.
