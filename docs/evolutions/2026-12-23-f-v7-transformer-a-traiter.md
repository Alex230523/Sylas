# 2026-12-23 — F — Communication V7, étape 10B : « Transformer en… » et « À traiter » (12.2, 12.4)

Suite de 10A ([note E](2026-12-23-e-v7-reponses-attendues.md)). Écrans aux jetons du [style Givre](../decisions/0057-style-givre.md) ;
« À traiter » suit la maquette d'Aujourd'hui.

## Ce qui change pour Alex

- **Transformer en…**, depuis un mail ou un message : Tâche, Événement, Note, Dépense, Candidature, Contact, Document
  administratif, Réservation, Opportunité de sponsoring. Les champs trouvés sont préremplis, ce qui manque est nommé, tout
  se corrige, puis une seule confirmation.
- **Pas de doublon** : ce qui existe déjà (créé ici, par une règle ou par un ancien bouton) est proposé à l'ouverture.
  « En créer un autre » reste possible.
- **Lien retour** : l'élément créé mène au mail ou au message exact, même loin dans une conversation.
- **Discrétion** : une conversation privée ne préremplit aucun de ses mots ; un calendrier vu par les proches n'est
  jamais choisi d'office ; rien ne part vers iCloud sans la case.
- **Aujourd'hui › À traiter** remplace « Mails à traiter » et « Qui attend quoi » : mails, messages et relances, avec
  des filtres. Un échange n'y est qu'une fois, avec tous ses motifs (attend ta réponse, échéance, facture, rendez-vous à
  confirmer, important, document). « Traité » le retire. Regarder ne marque rien lu.

## Technique

- Migration additive `202612231336_transformations.sql` : table `transformations` ; état « opportunité » d'un sponsor, qui n'entre dans aucun total.
- `src/domains/transform/` (préparer, créer, lien retour), `mail/attention.ts`, `messages/attention.ts`,
  `finances/match.ts`. Action `communication.transform`, interdite à une IA. Chaque élément passe par la fonction de
  création de son module, tout ou rien ; verrou et empreinte contre la double confirmation.
- `/messages?fil=…#bulle-…` ouvre un message précis (dix pages remontées au plus).
- Tests : `transformations.integration.ts` (12), `a-traiter.integration.ts` (3), `v7-transformer.spec.ts` (3). Tests
  d'Aujourd'hui adaptés au nouveau nom de la carte ; `MailList`, sans emploi, est retiré.
- Corrigé en chemin : lever le doigt après un appui long pressait le bouton apparu dessous (Messages) ; après l'insertion
  d'une image, le curseur n'allait pas toujours dans « Texte alternatif » (Mails ; annuler une séance prévue affichait « page introuvable »
  au lieu de la confirmation (Sport, d'où les échecs intermittents de `lot-05` « plan 42 »).

## Limites

- **Dépense** : Finances lit les comptes, donc on relie une dépense déjà relevée. Aucune n'est créée.
- **Candidature** : SYLAS n'a pas de module Candidatures ; c'est un dossier de Tâches avec date de dépôt et montant.
- **Document** : pièces jointes des mails seulement (la relève des messageries ne donne pas les fichiers).
- **Slack** garde son bouton « + Tâche » : ses messages ne sont pas encore lus dans un fil.
- Dates et montants lus par des règles, sans IA : le premier jour cité est proposé, à vérifier.
- « Rendez-vous à confirmer » se reconnaît à une invitation jointe ou à l'objet du mail.
- Le lot 2B de Givre trouvera « À traiter » déjà faite, avec ses filtres : il lui reste à y joindre « À valider », « À
  classer » et les nouveautés, comme sur la maquette.

## Ce qui reste (étape 10)

- 10C : relations à entretenir, cadeaux et anniversaires, historique des changements, préparer un rendez-vous (C12).
- 10D : recette complète, matrice des résultats, captures, limites par source.
