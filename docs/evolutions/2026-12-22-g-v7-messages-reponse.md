# 2026-12-22 — G — Communication V7, étape 07D (fin) : répondre dans Messages (MSG9)

Dernière partie de l'étape 07 du chantier [Communication V7](../communication/README.md) : la réponse dans Messages,
avec l'assistant de rédaction livré juste avant (07D, première partie).

## Ce qui change pour Alex

- **Un éditeur de réponse ancré au bas de la conversation** : cadre arrondi, champ qui grandit jusqu'à environ six
  lignes puis défile, « Emoji », « Assistant » (avec le nombre de suggestions), et à droite le bouton d'action. Au-dessus
  du champ : « Réponse à Lou · WhatsApp », ou « Groupe … · … » pour un groupe.
- **Le brouillon est gardé** pour cette conversation (et ce sous-fil) seulement, chiffré dans SYLAS : il revient après
  un rechargement ou un aller-retour, et changer de conversation ne le déplace jamais. « Supprimer le brouillon » le
  retire. Il remplace l'ancien « Brouillon personnel », qui ne vivait que sur l'écran.
- **Là où l'envoi n'est pas possible** (Slack, extraits partagés, et aujourd'hui toutes les conversations Beeper) :
  « Copier le brouillon » (seulement sur clic) et « Ouvrir dans WhatsApp » (la conversation si un lien autorisé existe,
  sinon l'application ; jamais de texte dans l'adresse), avec la raison et « tu devras choisir la conversation ».
- **Là où l'envoi est autorisé et testé** (quand la relève du Mac le déclarera) : « Envoyer » nomme le destinataire et
  l'application. Un double clic ou une coupure réseau n'envoient qu'une fois ; l'envoi apparaît sous le fil avec son
  état (En cours, Envoyé, Échec, Envoi à vérifier) ; « Annuler l'envoi » tant qu'il n'est pas parti, « Réessayer » ou
  « Remettre dans le brouillon » après un échec, « Vérifier dans l'historique » quand l'issue est incertaine (aucun
  nouvel essai avant). Le message qui revient par la relève confirme l'envoi.
- **« Répondre » dans le résumé** « Derniers messages reçus » ouvre l'éditeur de la bonne conversation, curseur dans
  le champ, sans rien transmettre.
- **L'assistant de rédaction** dans la réponse : corrections locales, « Tout corriger » (défait par Cmd+Z en une
  fois), et sur une sélection les outils d'IA après accord, comme dans les mails. Texte simple : aucune balise ni
  bloc des Mails n'entre dans un message.
- Jamais de réponse automatique : un agent peut préparer un brouillon avec l'accord d'Alex, jamais envoyer.

## Pour la relève du Mac (à faire avec Alex, `agent.py update`)

Rien n'a été changé sur le Mac. Pour que « Envoyer » apparaisse, l'agent devra (protocole complet dans le
[cahier des Messages](../cahier-des-charges/messages.md#envois-depuis-sylas-msg9-pour-la-relève-du-mac)) :

1. tester lui-même l'envoi par Beeper sur chaque compte, puis ajouter `"send": true` pour ce réseau dans son bilan ;
2. lire `GET /api/capture/messages/envois` (chaque envoi n'est rendu qu'une fois), envoyer par Beeper ;
3. répondre `POST /api/capture/messages/envois` avec `sent` et l'identifiant natif, `failed` ou `uncertain`.

## Technique

- Migration additive `202612221633_messages_brouillons_envois.sql` : `message_drafts` (propriétaire, conversation,
  sous-fil, texte chiffré, message cité, révision) et `message_sends` (jeton unique, texte chiffré, empreinte à clé
  du texte, état, code court, écho relié).
- `src/domains/messages/compose.ts` : brouillon à révision, droit d'envoyer (`sendCapability` : conversation Beeper
  non exclue, relève en service, réseau déclaré `send` et en bon état), file d'envoi idempotente, prise unique par
  l'agent (`FOR UPDATE SKIP LOCKED`), résultats, délai de dix minutes vers « à vérifier », vérification dans
  l'historique, nouvel essai, retour au brouillon, rapprochement de l'écho à l'arrivée d'un message envoyé
  (`ingestThreads`). `relay.ts` : champ facultatif `send` du bilan ; lectures en séquence (appelées dans une
  transaction).
- Actions `messages.draft.save`, `messages.draft.delete` (agents : validation), `messages.send`,
  `messages.send.retry` (agents : interdit), `messages.send.verify`, `messages.send.withdraw`, `messages.sends.claim`
  et `messages.sends.report` (jeton Messages). Routes `/api/messages/reponse…` et `/api/capture/messages/envois`.
- Écran : `src/components/messages/message-composer.tsx` ; `src/components/writing/text-assistant.tsx`, l'assistant
  pour un champ de texte simple (remplacements par la saisie du navigateur, pour garder Cmd+Z).
- Tests : `messages-reponse.integration.ts` (5), `v7-messages-reponse.spec.ts` (3).

## Limites

- Aucun envoi réel tant que l'agent du Mac n'est pas mis à jour ; le parcours d'envoi est vérifié avec une relève
  fictive.
- Réponse citée : l'aperçu est prévu (brouillon, retrait), mais aucune bulle ne propose encore « Citer », et l'envoi
  partirait sans citation native (SYLAS ne garde que l'empreinte de l'identifiant d'origine).
- Pièce jointe, image, mention et vocal ne sont pas proposés : aucune voie d'envoi pour eux.
- Un champ de texte ne souligne pas les fautes : les suggestions se lisent dans le panneau.
- Slack : lecture seule (pas de droit d'écriture accordé).
