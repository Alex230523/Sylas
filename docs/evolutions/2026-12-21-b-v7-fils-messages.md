# 2026-12-21 — B — Communication V7, étape 02A : conversations durables dans Messages

Étape 02 du chantier Communication V7, partie Messages (MSG2 et MSG3). La partie Contacts (identités, liens orientés,
présence par occurrence) suit dans une pull request à part.

- **Conversations durables** (`src/domains/messages/threads.ts`, migration `202612210744_fils_messages`) : compte, fil
  et message, chacun retrouvé par une empreinte HMAC à clé de son identifiant natif (`keyedDigest`) ; noms, auteurs et
  textes chiffrés ligne par ligne. Deux sens, groupes, ordre natif, modification et suppression répercutées, texte
  coupé signalé, aucun doublon à la seconde relève, pagination de la liste des fils et des messages d'un fil.
- **Relève du Mac 2.0** (`mac/messages/releve.py`, agent : empreinte ajoutée à `TRUSTED`) : contrat 2, deux sens,
  groupes, pièces jointes décrites sans adresse, lots bornés en octets, puis rattrapage des archives sans notification.
  Le contrat 1 reste accepté tant que l'agent n'est pas mis à jour (`agent.py update` sur le Mac).
- **Anciens messages rattachés** : retrouvés par leur empreinte du contrat 1, ils rejoignent leur conversation et
  leurs liens (contact, casquette, échéance) passent au fil ; ceux qui ne reviennent pas restent visibles comme avant.
- **Slack** : conversations privées et groupes privés gardés dans les deux sens à chaque passage, sans requête de
  plus ; deux conversations remontées d'une page par passage jusqu'au premier message.
- **Réglages › Messages › Conversations relevées** : tout est intégré d'office ; recherche, exclusion qui tient au
  renommage, mode privé, effacer la copie locale (rien n'est supprimé à la source).
- **Messages** : une ligne par conversation (« Vous : … », prénom de l'auteur dans un groupe, « Conversation
  privée »). L'écran du fil arrive à l'étape 05.

Test corrigé : `messages-history` simulait une installation d'avant Messages avec toutes les migrations horodatées
venues après ; il la simule maintenant sans elles (son intention, les trois migrations Messages sous leur nom, est
gardée et vérifiée).

Reste à faire : canaux Slack (portées à accorder par Alex), lecture du fil et lecture synchronisée (étape 05), mesure
réelle des capacités Beeper sur le Mac.
