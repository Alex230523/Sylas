# Messages

| Lot | Difficulté | Urgence | État                                          | Identifiant |
| --- | ---------- | ------- | --------------------------------------------- | ----------- |
| 2   | 3/5        | 4/5     | Livré, en recette (intégration du 19/12/2026) | `messages`  |

Ce qui attend une réponse ailleurs que dans les mails : Slack, WhatsApp personnel, Messenger, Instagram et
LinkedIn, au même endroit, relié aux contacts et aux casquettes. Un module **à part des Mails** : il a son
interrupteur (Réglages › Modules), son menu et son compteur.

SYLAS **lit** : il n'envoie rien, ne marque rien comme lu, ne supprime rien à la source. Répondre se fait dans
l'application d'origine (le lien de chaque échange y mène).

## Fonctionnalités

- Slack : messages privés et mentions sans réponse, relevés toutes les dix minutes ; « Ignorer », « + Tâche ». —
  **Livré** (lot 20, passé des Mails aux Messages le 19/12 ; [runbook](../runbooks/brancher-slack.md)).
- Relève automatique depuis le Mac (Beeper Desktop) : nouveaux textes privés **entrants** des comptes personnels
  choisis, toutes les deux minutes, reprise après une veille (douze heures de rattrapage par passage),
  dédoublonnage par empreinte opaque. — **Livré**, en service sur le Mac depuis le 18/12 (4 comptes)
  ([mac/messages](../../mac/messages/README.md)).
- Partage à la main : coller ou déposer un export (WhatsApp, Messenger, Instagram, LinkedIn), aperçu avant
  d'enregistrer ; service macOS « Partager avec SYLAS ». — **Livré**.
- Relier un échange à un contact et à une casquette, choisir une échéance de réponse ; depuis la fiche d'un
  contact, « Messages en attente de ce contact ». — **Livré**.
- Filtres par réseau, par contact, « à répondre » ; regroupement par conversation. — **Livré**.
- Compteur du menu : échanges Slack en attente et messages avec une échéance de réponse (un message reçu sans
  échéance se lit, il ne s'empile pas). — **Livré** (19/12).
- Notifications : une alerte « De nouveaux messages sont arrivés » à la fois (pas une par relève), sans
  extrait ; Slack, une alerte par relevé, sans extrait. — **Livré** (19/12).
- Indicateur de la relève du Mac dans SYLAS (Messages et Réglages › Messages) : à jour, en retard (plus de
  6 minutes), arrêtée (plus d'une heure) ; état par compte avec l'agent 2.0 ; alerte si plusieurs jetons Messages
  sont actifs. Remplace l'extension Chrome. — **Livré** (19/12), à vérifier sur le Mac après `agent.py update`.
- Rattrapage à la demande (31/12/2026) : Réglages › Messages, « Demander un rattrapage » sur 24 heures ou 3 jours ; la relève 2.4
  reçoit la demande à son passage suivant et relit, sans rien doubler. SYLAS ne va jamais chercher sur le Mac.

- **Conversations durables** (Communication V7, étape 02, 21/12/2026) : chaque conversation native d'un compte devient
  un fil stable (une personne sur trois plateformes = trois fils ; un renommage ne crée pas de fil) avec ses messages
  dans les deux sens, l'ordre de la source, les modifications et suppressions, les pièces jointes décrites ; une seule
  ligne par conversation dans Messages. Relève du Mac 2.0 (deux sens, groupes, archives) et Slack (conversations
  privées et groupes privés dans les deux sens, rattrapage page par page). Les anciens messages isolés sont rattachés à
  leur conversation quand la relève les retrouve, avec leurs liens. — **Livré** (lecture du fil : étape 05).
- **Menu, conversation ouverte, lecture** (Communication V7, étape 05C, 21/12/2026) : un second menu (Conversations, Non lus, À répondre, Mentions, Groupes, Favoris, Épinglées, Plateformes avec leurs non-lus, Projets existants, les 22 catégories des Mails, Sans classement), masquable et mémorisé ; favori et épinglage distincts, l'épinglée en tête ; catégories de la conversation entière (jamais d'un message seul). La conversation s'ouvre en bulles (reçues à gauche, envoyées à droite, par jour à Bruxelles, « Nouveaux messages », liens, pièces jointes décrites, texte coupé signalé), pages anciennes sans saut, « ↓ N nouveaux messages » si on relit plus haut, recherche dans le fil (Précédent / Suivant, retour à la position d'origine), autres fils directs de la même personne, « Infos » en fenêtre (participants connus, catégories, fichiers, liens). Lecture : un curseur par conversation, qui n'avance que sur une ouverture volontaire et un affichage effectif, ne recule jamais, et ne demande à Beeper de marquer lu que le fil entier quand plus rien n'est à lire ; « Non lu » reste local ; Slack reste local (pas de droit d'écriture) ; un rattrapage d'archives ne crée pas de non-lus ; la source peut dire ses non-lus (champ facultatif du contrat 2). — **Livré**, relève 2.1 comprise (24/12) ; à vérifier sur le Mac après `agent.py update`, puis `agent.py ecriture`.
- **Derniers messages reçus** (Communication V7, étape 05D, 21/12/2026) : à l'ouverture de Messages, sans conversation ouverte, un résumé par extraits (sans IA) de ce qui est arrivé depuis la dernière consultation (24 h au premier accès), 24 heures, 7 jours ou le résumé précédent ; une carte par conversation, ce qui attend une réponse d'abord ; filtres ; lot figé pendant l'aller-retour avec une conversation ; repère qui n'avance qu'une fois le résumé affiché et visible ; heure d'arrivée, import d'historique écarté ; privé et exclu jamais résumés ; ne marque rien lu, sauf « Marquer les N messages résumés comme lus », limité au lot. — **Livré** ; reste : résumé IA facultatif, mentions hors Slack, échéances extraites.
- **Répondre** (Communication V7, étape 07D, MSG9, 22/12/2026) : un éditeur ancré au bas de la conversation (cadre arrondi, champ qui grandit jusqu'à six lignes puis défile, emoji, assistant de rédaction), qui nomme le destinataire et l'application (« Groupe … » pour un groupe). Le brouillon est gardé chiffré pour cette conversation et ce sous-fil seulement, au rechargement comme en changeant de conversation, jusqu'à ce qu'Alex le supprime ou que l'envoi soit confirmé. **Envoyer** n'apparaît que là où l'envoi est autorisé et testé : une conversation Beeper dont la relève du Mac, en service, déclare l'envoi testé pour ce réseau. Un double clic ou une reprise réseau n'envoie qu'une fois ; le compte, le fil et le droit sont revérifiés au dernier moment ; états En cours, Envoyé, Échec, Envoi à vérifier ; une issue incertaine se cherche dans l'historique avant tout nouvel essai ; l'écho du message confirme l'envoi. Ailleurs (Slack, extraits, Beeper sans envoi testé) : « Copier le brouillon » (seulement sur clic) et « Ouvrir dans … » (la conversation si un lien autorisé existe, sinon l'application, sans texte dans l'adresse). « Répondre » depuis le résumé ouvre l'éditeur de la bonne conversation sans rien transmettre. Jamais de réponse automatique : un agent peut préparer un brouillon avec l'accord d'Alex, jamais envoyer. — **Livré**, relève 2.1 comprise (24/12, protocole ci-dessous) ; à vérifier sur le Mac après `agent.py ecriture`.
- **Alertes, gestes et état** (Communication V7, étape 09E, MSG9, 23/12/2026) : règles d'alerte par conversation, contact (conversation directe), projet ou plateforme, la plus précise gagne ; périodes de tranquillité par horaire ou pendant un événement, avec exceptions explicites et sans rattrapage ; contenu de l'alerte masqué par défaut ; archivage dans SYLAS seulement ; gestes réglables, chacun avec son bouton ; « État des plateformes » dans Réglages › Messages.
- **Photos, vocaux et fichiers** (Communication V7, étape 12A, MSG9, 24/12/2026) : une pièce ne vient que demandée ; la relève du Mac (2.2) l'apporte, SYLAS la garde chiffrée sept jours. Vocal à 1×, 1,25×, 1,5× ou 2×. Galerie d'une conversation (Photos, Vidéos, Documents, Liens, Vocaux), filtres par texte, auteur et date, retour au message. Un fichier expiré, introuvable, trop lourd ou un Mac éteint se disent en clair. — **Livré**.
- **Envoyer une photo ou un fichier** (Communication V7, étape 18B, MSG9, 26/12/2026) : « Photo » et « Fichier » dans l'éditeur, seulement là où la relève du Mac (2.3) sait les envoyer. Une pièce par message, 20 Mo au plus, avec ou sans texte. « Photo » la redessine dans le navigateur : la position et les données de l'appareil n'y sont plus. « Fichier » part tel quel. La pièce attend dans le brouillon de sa conversation, sept jours au plus ; choisir n'envoie rien.
- **Transcription des vocaux** (Communication V7, étape 17B, MSG9, 26/12/2026) : un vocal demandé avec « Écouter » est aussi écrit, par un moteur installé sur la machine de SYLAS (profil Docker « vocaux », [ADR 0066](../decisions/0066-transcription-locale-des-vocaux.md)) ; ni le son ni le texte ne sortent. Passages incertains soulignés et jamais pris pour une demande, une décision ou une date ; « Voir les instants » ; « Rattraper », résumé, décisions et engagements disent « d'après un vocal ». Jamais un ancien vocal non demandé, jamais une conversation privée. — **Livré**, à installer ; qualité à éprouver sur de vraies voix.
- **Traduction** (Communication V7, étape 17D, MSG9, 26/12/2026) : un message, ou toute une conversation (« Traduire ce fil », choix gardé), lu en français depuis le néerlandais, l'anglais ou l'allemand, par un traducteur installé sur la machine de SYLAS (profil Docker « traduction », [ADR 0067](../decisions/0067-traduction-locale-des-messages.md)). Langue affichée, original à un appui, chiffres, liens et noms manquants signalés. Une réponse se montre dans ses deux versions, avec son retour en français, avant qu'Alex choisisse. Aucune traduction n'est enregistrée ni montrée hors de la conversation ouverte ; rien n'est envoyé. — **Livré** ; ni « Rattraper », ni les vocaux, ni les fils de réponses ne sont traduits.
- **Recherche de fichiers et rangement** (Communication V7, étape 12B, MSG9, 24/12/2026) : `/recherche/fichiers` cherche dans les pièces des mails, des messages et dans Documents (nom, texte autour, personne, lieu, type, projet, dates) ; un fichier vu à plusieurs endroits apparaît une fois, avec ses sources. « Ranger… » classe une photo ou un PDF d'une conversation au coffre : titre, catégorie et projet à valider, double identique signalé. — **Livré** ; le contenu des pièces n'est pas cherché.
- **Messages enregistrés, citations, filtres, projets** (Communication V7, étape 15A, MSG5 et MSG7, 25/12/2026) : « Enregistrer » garde un repère vers une bulle (`/messages/enregistres`), jamais une copie de son texte. Une réponse montre le message cité et y mène. Dans un groupe, « Filtrer » : réponses à toi, fichiers, décisions, dates, une personne. Une conversation a un projet principal et d'autres projets existants (Infos → Projets) ; seul le principal décide des alertes et du rangement des pièces. — **Livré**.
- **Tri, regroupement, projet proposé** (Communication V7, étape 15B, MSG5, 25/12/2026) : la liste se trie et se regroupe par projet, catégorie ou canal, et se filtre par compte. Une conversation sans projet peut en recevoir la proposition, avec son motif ; rien ne change sans validation. L'onglet Communication d'un projet réunit ses mails, discussions et groupes. — **Livré**.
- **Conversations privées de Slack** (Communication V7, étape 16A, MSG5 et MSG7, 25/12/2026) : elles s'ouvrent dans Messages comme les autres, avec leurs fils de réponses. Un échange en attente et sa conversation ne font qu'une ligne ; répondue, elle reste. Toujours en lecture seule. — **Livré**.
- **Canaux Slack** (Communication V7, étape 18A, MSG2 et MSG3, 26/12/2026) : ceux dont Alex est membre, publics et privés, intégrés d'office et lus dix par passage, chacun son tour ; aucun n'est rejoint. Une mention garde sa ligne et ouvre son message dans le canal ; un canal n'attend pas de réponse et ne sonne pas. Exclu dans SYLAS, il n'est plus interrogé. Sans les droits `channels:read` et `groups:read`, le reste continue et Réglages dit ce qui manque. — **Livré**.
- **Filtres à plusieurs valeurs, portraits de groupe** (Communication V7, étape 16B, MSG5 à MSG7, 25/12/2026) : plusieurs plateformes, projets ou catégories à la fois ; les filtres actifs se retirent un par un et valent aussi pour le résumé. Un groupe montre les initiales de ceux qui y ont écrit récemment. — **Livré**.
- **Photos dans le portrait d'un groupe** (1er janvier 2027, demande d'Alex : « pour les groupes, mosaïque de photos des contacts ») : dans la mosaïque d'un groupe, l'en-tête de la conversation, les bulles et l'onglet Participants, un auteur récent montre la photo de sa fiche quand **une seule** fiche porte exactement son nom (casse et accents ignorés) et qu'elle a une photo ; sinon il garde son initiale. Deux fiches du même nom ne montrent personne. L'auteur n'est pas relié à la fiche : c'est une image à l'écran. Rien pour une conversation privée ou exclue. Une conversation à deux montre déjà la photo de la personne quand elle est reliée à une fiche.
- **Rattraper une conversation** (Communication V7, étape 17A, MSG6, 26/12/2026) : demandes, changements, décisions et dates d'une période, chacun avec son message ; proposé dès dix non-lus ; repris sur les cartes du résumé. Des règles, sans IA ; rien n'est enregistré ni marqué lu. — **Livré**, à éprouver sur de vraies conversations.
- **Promesses, changements de programme, décisions** (Communication V7, étape 12C, MSG9, 24/12/2026) : `/engagements` montre ce que mails et messages annoncent. Promesse : confirmer, corriger, en faire une tâche, tenue, ignorer ; la même dite dans deux canaux n'en fait qu'une. Changement : événement, ancienne et nouvelle valeur, message source ; l'agenda ne bouge qu'après validation, sur la version relue. Infos → Décisions : historique et correction ; la décision du moment dans le résumé. — **Livré**, par règles (français surtout), sans IA.
- **Conversations relevées** (Réglages › Messages) : groupes et conversations intégrés d'office, recherche, exclusion
  qui tient au renommage, mode privé, « Effacer la copie locale » (rien n'est supprimé à la source). — **Livré**.
- **Logo de la plateforme sur la pastille** (29/12/2026) : la pastille d'une conversation montre le logo de sa plateforme quand il est déposé, sinon ses deux lettres. Pas d'écran de réglage : le logo se dépose par l'action `messages.logo.set` (une image PNG, JPEG ou WebP de 48 Ko au plus, reconnue à ses octets), `messages.logo.remove` le retire. Les logos sont en base (`message_platform_logos`), jamais dans le dépôt public : ce sont des marques déposées. — **Livré**.
- « SYLAS propose » (31/12/2026, même maquette, 1) : quand un message d'une conversation dit un jour précis et une heure (14 derniers jours, rendez-vous à venir), une bulle sous le fil propose de l'ajouter à l'agenda : « Ajouter » crée l'événement (une heure, relié à la personne dans une conversation à deux), « Ignorer » ne le repropose plus. Des règles, sans IA ; rien n'est créé sans Alex. Jamais pour une conversation privée ou exclue, ni si l'agenda a déjà un événement à cette heure. Seule la réponse s'enregistre (`message_meeting_answers`, une empreinte). Action `engagements.meeting`, fermée aux agents. — **Livré**.
- Panneau de la personne (31/12/2026, maquette « À valider · Messages », 2) : dans une conversation à deux reliée à une fiche, la personne reste visible — anniversaire à venir, dernière rencontre, canaux, une idée de cadeau, lien « Fiche complète ». À droite de la conversation quand la colonne fait au moins 640 px, en bandeau au-dessus sinon. Jamais pour un groupe ; lecture seule (`POST /api/contacts/panneau`) ; les notes de la fiche n'y figurent pas. — **Livré**.
- Messages simplifiés (1er janvier 2027, maquette « À valider · Messages simplifiés », première partie) : l'en-tête d'une conversation porte six icônes (favori, chercher, épingler, marquer lu, sourdine, plus) ; Marquer non lu, Archiver, Traduire ce fil, Rattraper, Filtrer, Galerie et Infos sont derrière « Plus d'actions ». « Contact, contexte et échéance » est un bouton en haut (« Relier à une fiche… » quand aucune fiche n'est reliée). **Sourdine** : une conversation en sourdine se lit sous « En sourdine » mais n'entre plus dans « Derniers messages reçus », « à répondre » d'Aujourd'hui, les alertes, les compteurs du menu, « SYLAS propose » ni les promesses (colonne `muted_at`). **Derniers messages reçus** : une ligne par conversation avec le dernier extrait, une flèche qui ouvre l'éditeur de réponse sous la ligne, « Ouvrir le fil » et « ✓ Lu » ; une conversation dont tout le lot est lu sort de la liste (« Afficher aussi les conversations déjà lues » la remontre) ; la période et l'explication sont rangées sous « Période et options ». — **Livré**. « Traduire » sous un message reçu en langue étrangère reconnue — **Livré**. Photos et vidéos affichées sans demande (1er janvier 2027) : une conversation ouverte demande d'elle-même ses dix dernières photos et vidéos (20 Mo au plus chacune) ; un document, un vocal, une pièce plus ancienne ou en échec garde son bouton ; le fichier reste effacé après 7 jours — **Livré**. La maquette est entièrement livrée.

## Données et connecteurs

| Table                                              | Contenu                                                                                                                                                   |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slack_waiting`                                    | Ce qui attend dans Slack (extrait de 280 caractères, lien), liens contact / casquette / échéance (0059)                                                   |
| `shared_messages`                                  | Messages du Mac ou partagés : expéditeur et texte **chiffrés** (`encryptField`, contexte par ligne), réseau, date (0060)                                  |
| `message_receipts`                                 | Empreintes opaques déjà reçues du Mac : un message n'entre qu'une fois, même supprimé depuis (0061)                                                       |
| `message_relay_reports`                            | Dernier bilan de la relève par jeton : réseau, état dans une liste fermée, heure, ajouts (202612191544)                                                   |
| `message_accounts`                                 | Compte d'une source (Beeper par réseau, espace Slack), par empreinte à clé ; couverture de l'historique (202612210744)                                    |
| `message_threads`                                  | Conversation durable : empreinte à clé de l'identifiant natif, nom chiffré, genre, liens, exclusion, mode privé                                           |
| `message_entries`                                  | Message d'une conversation : sens, auteur et texte chiffrés, ordre natif, modification, suppression, texte coupé signalé                                  |
| `message_drafts`                                   | MSG9 : brouillon de réponse par propriétaire, conversation et sous-fil ; texte **chiffré**, message cité, révision (202612221633)                         |
| `message_sends`                                    | MSG9 : file d'envoi ; jeton unique par envoi, texte **chiffré**, empreinte à clé du texte, état, code d'erreur court, écho relié                          |
| `message_out_files`                                | 18B : fichier joint à un brouillon, puis à un envoi ; nom et contenu **chiffrés**, octets effacés dès l'envoi confirmé ou après sept jours (202612262040) |
| `message_alert_settings`                           | 09E : réglage général, champs de l'alerte, gestes (une ligne ; 202612231012)                                                                              |
| `message_alert_rules`                              | 09E : une règle par conversation, contact, projet ou plateforme ; exception à la tranquillité                                                             |
| `message_project_refusals`                         | 15B : projet écarté pour une conversation, et quand (202612251304)                                                                                        |
| `message_saved_entries`, `message_thread_contexts` | 15A : repère vers une bulle enregistrée ; projets secondaires d'une conversation (202612251140)                                                           |
| `message_media_files`                              | 12A : pièce demandée (message, place), état, code d'erreur court, type lu sur les octets, contenu **chiffré** gardé sept jours (202612241209)             |
| `message_transcripts`                              | 17B : texte d'un vocal (message, place), **chiffré**, passages et instants ; état, essais, code d'erreur court (202612261626)                             |
| `message_quiet_periods`                            | 09E : jours, début et fin, heure de Bruxelles                                                                                                             |

Dépôt du Mac : `POST /api/capture/messages` avec un jeton de portée **Messages** (Réglages › Raccourcis iOS),
qui ne permet que de déposer des messages et un bilan (`messages.receive`, `messages.relay.report`). 30 lots
par minute au plus, 512 Ko par lot, 20 messages par lot.

### Envois depuis SYLAS (MSG9), pour la relève du Mac

Avec le même jeton **Messages** :

1. Dans son bilan (`POST /api/capture/messages`, `status.accounts[]`), l'agent ajoute `"send": true` pour un réseau
   **seulement après avoir testé lui-même l'envoi** sur ce compte. Sans ce champ (agents actuels), SYLAS ne propose
   pas l'envoi et l'écran garde « Copier le brouillon » et « Ouvrir dans … ».
2. `GET /api/capture/messages/envois` rend `{ sends: [{ id, platform, chat, text }] }` : chaque envoi n'est rendu
   **qu'une fois** (il passe « en cours »). `chat` est l'identifiant natif de la conversation.
3. Après l'envoi, `POST /api/capture/messages/envois` avec `{ results: [{ id, outcome, nativeId?, error? }] }` :
   `outcome` vaut `sent` (avec l'identifiant natif du message créé), `failed` ou `uncertain` ; `error` est un code
   court (`indisponible`, `refuse`, `introuvable`, `delai`, `autre`), jamais un texte de la source.
4. Le message envoyé revient par la relève ordinaire (`outgoing: true`) : SYLAS le relie à l'envoi. Un envoi pris
   et resté sans réponse plus de dix minutes devient « Envoi à vérifier ».

5. **Fichiers (18B)** : une relève qui sait les envoyer ajoute `"files": true` à côté de `"send": true`. Sans ce champ, un envoi
   avec fichier attend : elle n'enverrait que le texte. L'envoi porte alors `file: { name, size, mime }` ; `mime` peut être nul.
   `GET /api/capture/messages/envois/<id>` rend les octets, seulement pour un envoi pris et pas encore terminé. Raisons d'échec
   en plus : `trop_lourd`, `format`, `legende` (texte refusé avec un fichier). Si le fichier n'arrive pas jusqu'à Beeper, rien ne
   part, pas même le texte.
6. **Issue incertaine** : « Vérifier dans l'historique » ne conclut à l'échec que si la relève est repassée depuis l'envoi. Pour
   un fichier, l'écho confirme seul s'il a le même texte, le même nom ou la même taille ; s'il n'a que le même genre
   (`a_confirmer`), l'écran demande à Alex.

### Lectures à reporter (MSG8), pour la relève du Mac

`GET /api/capture/messages/lectures` rend `{ marks: [{ id, platform, chat, upTo }] }`. `upTo` est la clé d'ordre du dernier
message vu (`entrySortKey`) : la relève 2.1 marque lu jusqu'à ce message, jamais la conversation entière. Résultat par
`POST` avec `{ results: [{ id, ok, error? }] }`. Beeper fermé ou jeton sans droit d'écriture : elle ne répond rien, la demande
reste en attente. Un lot `chats[].unread` sans message ne crée jamais de conversation.

### Pièces à apporter (MSG9, étape 12A), pour la relève du Mac

`GET /api/capture/messages/medias` rend `{ files: [{ id, platform, chat, sortKey, sentAt, index }] }`, cinq au plus : `index` est
la place de la pièce dans le message. `POST /api/capture/messages/medias/<id>` dépose les octets (20 Mo au plus) ;
`POST /api/capture/messages/medias` avec `{ results: [{ id, error }] }` dit pourquoi une pièce ne vient pas : `expire`,
`introuvable`, `refuse`, `trop_lourd`, `indisponible` ou `autre`. Beeper fermé : la relève ne répond rien, la demande attend.

## Limites connues

- Un vocal n'est transcrit qu'après « Écouter », et seulement si le profil « vocaux » est installé ; aucun service distant n'est proposé. La recherche globale ne cherche pas dans les transcriptions (la galerie, si).
- Les lieux et les fiches de contact partagés ne sont pas distingués par la relève.

- Slack : les canaux demandent les portées `channels:read` et `groups:read`, à accorder par Alex ; sans elles, seules leurs
  mentions arrivent. Un message supprimé dans Slack reste dans SYLAS.

- Lectures faites dans les applications : répercutées depuis la relève 2.1, pour les 50 conversations les plus récentes de chaque compte.
- Seuls les textes encore présents dans Beeper au réveil du Mac sont rattrapés.
- WhatsApp Business n'est pas distingué de WhatsApp personnel si Beeper leur donne le même réseau : on ne
  sélectionne que les comptes personnels à l'installation.
- L'empreinte d'un message partagé à la main est un SHA-256 de son contenu (le contenu lui-même est chiffré) :
  quelqu'un qui lit la base peut vérifier qu'un texte qu'il connaît déjà y est. À remplacer par une empreinte
  à clé si le besoin se présente.
- Le menu latéral ne cache pas encore les modules coupés (comportement général de SYLAS, pas propre aux
  Messages) : la page Messages dit alors que le module est coupé.

- MSG9 : une réponse citée garde son aperçu dans SYLAS, mais part comme un message simple (l'identifiant natif du
  message cité n'est gardé que sous forme d'empreinte) ; le choix du message à citer depuis une bulle n'existe pas
  encore. Une seule pièce par message ; mention et vocal ne sont pas proposés dans la réponse. L'essai de `ecriture` porte sur un
  texte : le premier fichier réel est le vrai essai.
- Sans `"send": true` dans le bilan de l'agent, rien ne part d'ici : c'est le cas tant qu'Alex n'a pas réussi `agent.py ecriture`.

## Sécurité

Voir [SECURITE.md](../SECURITE.md) (intégration Messages du 19/12/2026). Aucun message reçu ne part
chez une IA (l'assistant de rédaction ne reçoit, après accord, qu'un passage du brouillon d'Alex) ; un agent qui lit un message n'a aucun outil d'action, et un agent de code n'exécute jamais une
instruction trouvée dans un message.
