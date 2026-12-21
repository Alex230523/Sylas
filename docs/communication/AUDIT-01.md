# Étape 01 — Audit de l'existant (21/12/2026)

Audit de `main` à `2ce8837` (après le plan unique, étapes 01 à 45 fusionnées). Il décrit **le code**, pas les
capacités maximales des plateformes ni l'état des comptes réels sur le Mac. Aucune donnée réelle n'a été lue.

Lus : AGENTS.md, CLAUDE.md, docs/MASTERPLAN.md, ARCHITECTURE.md, DESIGN.md, SECURITE.md (partie Messages), les README
de `src/domains/mail`, `src/domains/crm`, `mac/messages` et `mac/messages/automatique`, les cahiers des charges
`mails.md`, `crm.md`, `messages.md`, le runbook Slack.

## 1. Ce qui existe

### Mails (`/mails`, lot 2)

| Élément           | Existant                                                                                                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages             | `/mails` (liste par vue), `/mails/[id]` (page à part, pas de lecture à droite), `/mails/digest`                                                                                                                                       |
| Vues              | 8 : À traiter, Boîte, Newsletters, Factures, Billets, Commandes, Envoyés, Tout (`MAIL_VIEWS`)                                                                                                                                         |
| Classement        | Tri par règles puis Claude Haiku : 6 types (`action`, `info`, `facture`, `billet`, `commande`, `newsletter`), urgence, résumé, échéance ; correction d'Alex définitive ; casquette par expéditeur ou domaine (`mail_sender_contexts`) |
| Archive locale    | `mail_messages` : dossier, libellés, `is_read`, `is_starred`, texte et HTML bornés, pièces jointes décrites                                                                                                                           |
| Actions distantes | `mail_outbox` : `send`, `archive`, `mark_read`. **Aucun appel ne met `mark_read` en file** : ouvrir un mail ne le marque lu ni dans SYLAS ni chez le fournisseur                                                                      |
| Rédaction         | Une réponse texte par mail (`mail_drafts`), proposée par Claude Sonnet ou écrite par Alex ; envoi après « Envoyer » ; sérialisation texte (`mime.ts`, `outlook.ts`)                                                                   |
| Liens             | Tâche liée, facture payée (statut local), colis, contact de l'expéditeur (`sender-contact.tsx`), suivi de réponse                                                                                                                     |
| Actions (couche)  | 13 actions dans `src/actions/mail.ts`                                                                                                                                                                                                 |

### Contacts (`/contacts`, lot 3 et plan unique 35–36)

| Élément          | Existant                                                                                                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages            | `/contacts` (liste), `/contacts/[id]` (fiche, 451 lignes), `/contacts/organisations`, `/contacts/organisations/[id]`, `/contacts/doublons`                                             |
| Synchronisation  | iCloud CardDAV dans les deux sens (ADR 0023) ; champs gérés : N, FN, ORG, TITLE, EMAIL, TEL, BDAY, NOTE ; le reste de la vCard est gardé intact (photo, adresses, IMPP, URL non gérés) |
| Organisations    | Une par nom (sans casse ni accents), créée depuis le champ ORG ; adhésion `member_of`                                                                                                  |
| Relations        | `crm_relationships` : une relation **non orientée** par paire (index sur la paire), 6 types (famille, partenaire, ami, collègue, client, autre)                                        |
| Échanges         | `crm_interactions` : mail reçu ou envoyé, rendez-vous (invité), appel, message, note ; une source ne compte qu'une fois par personne                                                   |
| Doublons, fusion | Indices, comparaison, fusion avec accord et annulation (plan unique 35)                                                                                                                |
| Autres           | Relances, anniversaires, idées cadeaux, « Prendre des nouvelles » (Claude Sonnet), LinkedIn importé, contacts d'urgence (Santé)                                                        |
| Actions (couche) | 17 actions dans `src/actions/crm.ts`                                                                                                                                                   |

### Messages (`/messages`, intégration du 19/12)

| Élément           | Existant                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Page              | `/messages` : une liste d'échanges regroupés par conversation, filtres réseau / contact / « à répondre », liens contact, casquette, échéance |
| Slack             | `slack_waiting` : messages privés et mentions **sans réponse** (extrait de 280 caractères, lien) ; une réponse d'Alex fait sortir l'échange  |
| Relève du Mac     | `releve.py` lu par l'agent Python 2.0 : textes privés **entrants** de Beeper (WhatsApp perso, Messenger, Instagram, LinkedIn)                |
| Partage à la main | Coller un export ou « Partager avec SYLAS » (service macOS), aperçu avant d'enregistrer                                                      |
| Stockage          | `shared_messages` (expéditeur et texte chiffrés par ligne), `message_receipts` (empreintes déjà reçues), `message_relay_reports` (bilan)     |
| Actions (couche)  | 8 actions dans `src/actions/messages.ts`                                                                                                     |

### Droits

Les trois modules sont réservés au propriétaire : chaque page appelle `requireOwnerPage()`, aucune de leurs tables
n'est accordée au rôle `sylas_member` (migration 0041) ; aucun espace de proche ne les montre. Le jeton de la relève
du Mac n'a que `messages.receive` et `messages.relay.report`.

## 2. Constats MSG1 (vérifiés sur `2ce8837`)

Les cinq constats du cahier des charges, relevés sur la copie `def7d0b`, sont **toujours exacts** :

| Fichier                                                    | Constat vérifié                                                                                                                                                         |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mac/messages/releve.py` (`poll`, `extract`)               | `sender=others`, `chatType=single`, puis `isSender` écarté, `type` limité à `TEXT`, chats non `single` écartés, texte coupé à 4 000 caractères (`clipped`) sans le dire |
| `src/domains/messages/bridge.ts`, `shared.ts`              | L'empreinte est `sha256([compte, chat, message])` : les trois identifiants ne sont **pas** transmis séparément, aucun fil ne peut être reconstruit                      |
| `src/domains/messages/shared.ts` (`listShared`)            | `LIMIT 201` messages individuels, chacun devient une « conversation » d'un message (`messages: 1`)                                                                      |
| `src/domains/messages/slack.ts`, `src/connectors/slack.ts` | Seul ce qui attend une réponse est gardé ; répondre fait sortir l'échange : la conversation durable n'existe pas                                                        |
| `src/domains/messages/digest.ts`, `relay.ts`               | Alerte de relève et état du relais, sans contenu ; à garder                                                                                                             |

Autres points à connaître avant MSG2 :

- **Changer `releve.py` demande une mise à jour de l'agent sur le Mac.** L'agent 2.0 charge sa propre copie et refuse
  une version dont l'empreinte n'est pas dans sa liste `TRUSTED` (`agent.py`). Toute évolution de la relève (deux
  sens, groupes, historique) se termine par `agent.py update` sur le Mac, et le test CI échoue si l'empreinte n'est
  pas ajoutée. Pas de deuxième agent.
- `shareSchema` borne aussi le texte à 4 000 caractères côté serveur : les deux bornes bougent ensemble.
- Dossier `mac/messages/automatique` : `background.js` et `badge.js` (anciens fichiers de l'extension Chrome) sont
  encore copiés par l'agent (`FILES`). À examiner avant d'y toucher : l'agent les attend.

## 3. Écarts principaux (résumé)

Le détail exigence par exigence est dans [CHECKLIST.md](CHECKLIST.md). Les plus structurants :

1. **Pas de fil durable dans Messages** (MSG2) : ni identité de conversation, ni sens entrant / sortant, ni groupes,
   ni historique, ni pagination. C'est le préalable de MSG4 à MSG9.
2. **Pas de lecture synchronisée** : ni pour les mails (la file `mark_read` existe mais n'est jamais alimentée), ni
   pour les messages.
3. **Mails en deux pages** : pas de lecture à droite, pas de second menu, pas de projets ni des 22 catégories (8 vues
   aujourd'hui, dont 4 réutilisables : Factures, Billets, Commandes, Newsletters), pas d'étoile manuelle ni de vue
   Important, pas de clic droit, pas de sélection multiple, pas d'annulation de 20 secondes.
4. **Rédaction texte seule** : pas d'éditeur enrichi, pas de bouton, pas de signatures, pas de versions, pas de
   fenêtre de composition flottante ni de nouveau mail (seulement des réponses).
5. **Contacts plats** : liste sans grille, fiche sans les trois vues (Basique, Relationnelle, Géographique), relations
   non orientées et sans période, pas de rencontre distincte d'une invitation, pas de participants dans un événement,
   pas de carte, pas de graphe, pas de listes, pas d'export.
6. **Thème** : le design system « clair et calme » (ADR 0036) et le menu latéral à libellés ne correspondent pas au
   verre, au fond abstrait et au rail compact de 72 px de MAIL 1 validés par Alex. Une nouvelle ADR à l'étape 03
   remplacera en partie l'ADR 0036 ; le thème « clair et calme » reste la valeur opaque de repli (transparence à 0).
7. **Assistant de rédaction** : rien n'existe (aucun synonyme, correction ni reformulation dans les champs).

## 4. Capacités

Lecture du tableau : **Code** = implémenté dans SYLAS, pas encore éprouvé sur un vrai compte dans cette session ;
**Réel** = vu fonctionner sur le Mac d'Alex ; **Droit accordé** = le droit OAuth demandé aujourd'hui le permet, rien
n'est codé ; **Consentement** = demande un droit supplémentaire ; **Documenté** = décrit par l'API du fournisseur, non
vérifié ; **Absent** ; **Inconnu** = à mesurer sur un vrai compte.

### Mails

| Opération                          | Gmail (`gmail.modify`, `gmail.settings.basic`)                  | Outlook (`Mail.ReadWrite`, `Mail.Send`) |
| ---------------------------------- | --------------------------------------------------------------- | --------------------------------------- |
| Lire les nouveaux mails            | Code (historique incrémental)                                   | Code (delta)                            |
| Anciens messages d'un fil          | Droit accordé (non codé au-delà du branchement : 7 jours triés) | Droit accordé                           |
| Marquer lu                         | Code côté connecteur, **jamais appelé**                         | Code côté connecteur, jamais appelé     |
| Marquer non lu, étoile / drapeau   | Droit accordé                                                   | Droit accordé                           |
| Archiver                           | Code                                                            | Code (`move`)                           |
| Déplacer, corbeille, restaurer     | Droit accordé (suppression définitive exclue)                   | Droit accordé                           |
| Pièces jointes                     | Code (téléchargées pour Documents seulement)                    | Code (idem)                             |
| Brouillons chez le fournisseur     | Droit accordé                                                   | Code (brouillon intermédiaire d'envoi)  |
| Envoyer une réponse                | Code (texte)                                                    | Code (texte)                            |
| Nouveau mail, HTML, MIME multipart | Droit accordé, non codé                                         | Droit accordé, non codé                 |
| Comptes réellement branchés        | Inconnu (Réglages › Mails sur le Mac)                           | Inconnu                                 |

### Messages

| Opération                               | Slack (`im:*`, `mpim:*`, `search:read`, `channels:history`, `groups:history`, `users:read`)        | Beeper Desktop API (WhatsApp perso, Messenger, Instagram, LinkedIn)                                                                    |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Messages entrants privés                | Code (en attente seulement)                                                                        | **Réel** : relève en service sur le Mac depuis le 18/12, 4 comptes                                                                     |
| Messages sortants (y compris téléphone) | Droit accordé (`conversations.history`)                                                            | Documenté (`isSender`), écarté par `releve.py`                                                                                         |
| Groupes et canaux                       | Droit accordé (mpim, mentions) ; canaux publics : lecture d'historique pour les mentions seulement | Documenté (`/v1/chats`), écarté par `releve.py`                                                                                        |
| Sous-fils                               | Code partiel (`conversations.replies` pour les mentions)                                           | Sans objet                                                                                                                             |
| Historique ancien                       | Droit accordé, non codé                                                                            | Documenté (`/v1/messages/search`, `/v1/chats/{id}/messages`) ; portée réelle inconnue par réseau                                       |
| Participants, auteurs                   | Code (`users.info`)                                                                                | Documenté (`participants`)                                                                                                             |
| Pièces jointes, vocaux                  | Inconnu                                                                                            | Documenté (`/v1/assets/download`), écarté (`type` ≠ `TEXT`)                                                                            |
| Réactions, modifications, suppressions  | Inconnu                                                                                            | Documenté (réactions, modification) ; suppressions inconnues                                                                           |
| Statut de lecture                       | Inconnu                                                                                            | Documenté (`lastReadMessageSortKey`, `/v1/chats/{id}/read` et `/unread` dans les versions récentes) ; à vérifier sur la version du Mac |
| Envoyer                                 | Consentement (`chat:write`)                                                                        | Consentement : le jeton Beeper doit avoir « Allow sensitive actions » ; **jamais pendant les essais**                                  |
| Archiver un fil                         | Absent (pas d'archivage Slack d'un DM)                                                             | Documenté (`/v1/chats/{id}/archive`)                                                                                                   |
| Événements poussés                      | Absent (interrogation toutes les 10 min)                                                           | Documenté (WebSocket expérimental) ; relève actuelle toutes les 2 min                                                                  |
| Ouvrir le fil précis dans l'application | Code (permalien)                                                                                   | Documenté (`/v1/focus`) ; lien web par réseau seulement aujourd'hui                                                                    |

WhatsApp Business, Signal, Telegram et les autres réseaux de Beeper ne sont **pas** activés et ne le seront pas
implicitement (MSG1).

### Contacts et agenda

| Opération                               | iCloud CardDAV                                                                                 | Agenda (CalDAV iCloud, Google)                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Lire, créer, modifier, supprimer (ETag) | Code                                                                                           | Code                                                                                              |
| Champs gérés                            | 8 (N, FN, ORG, TITLE, EMAIL, TEL, BDAY, NOTE) ; adresses, profils, photo gardés mais non gérés | Titre, dates, lieu, statut, récurrence                                                            |
| Invités d'un événement                  | Sans objet                                                                                     | Code en lecture (repérés pour l'historique des échanges) ; pas de réponse ni de présence stockées |
| Groupes iCloud                          | Ignorés                                                                                        | Sans objet                                                                                        |

## 5. Tests de référence (avant toute modification)

Lancés sur `2ce8837`, base de test jetable, données fictives :

| Suite                                                                                      | Résultat |
| ------------------------------------------------------------------------------------------ | -------- |
| Unitaires Mails, Contacts, Messages, Slack (9 fichiers)                                    | 73 / 73  |
| Intégration CardDAV, fusion, CRM, expéditeurs, mails, pont Messages, historique, Slack (8) | 77 / 77  |
| Python `mac/messages/test_releve.py`, `automatique/test_agent.py`                          | OK, OK   |
| Bout en bout `messages.spec.ts`, `lot-02.spec.ts`, `lot-03.spec.ts`                        | 43 / 43  |

Ces suites restent la référence : une étape suivante qui les fait échouer casse un comportement existant.

## 6. Volumes et états initiaux

Les volumes réels sont sur le Mac, et cet audit n'y touche pas. Pour les relever sans lire aucun contenu (des nombres
seulement), Alex peut lancer, quand il le souhaite :

```bash
cd ~/Sylas/app/deploy && docker compose exec -T -e PGOPTIONS='-c default_transaction_read_only=on' db \
  psql -U sylas -d sylas -XAt -c "
SELECT 'mails', count(*) FROM mail_messages UNION ALL
SELECT 'comptes mail', count(DISTINCT connector_id) FROM mail_messages UNION ALL
SELECT 'personnes', count(*) FROM crm_people UNION ALL
SELECT 'organisations', count(*) FROM crm_organizations UNION ALL
SELECT 'relations', count(*) FROM crm_relationships UNION ALL
SELECT 'échanges', count(*) FROM crm_interactions UNION ALL
SELECT 'messages relevés', count(*) FROM shared_messages UNION ALL
SELECT 'Slack en attente', count(*) FROM slack_waiting UNION ALL
SELECT 'événements', count(*) FROM calendar_events;"
```

La transaction est en lecture seule, comme celle de `deploy/diagnostic-version.sh` : la requête ne peut rien écrire.

## 7. Références visuelles

| Référence              | Ce qu'on en retient                                                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MAIL 1                 | Composition : rail anthracite, second menu, titre, +, recherche en pilule, segments Tous / Lus / Non lus, lecture blanche à droite, verre sur fond coloré                                                    |
| MAIL 2                 | Hiérarchie d'une fiche : identité, actions rapides, coordonnées, contexte, activité, notes (sans pipeline commercial)                                                                                        |
| MAIL 3                 | Fiche latérale calme : portrait rond, actions en pastilles, séparateurs fins                                                                                                                                 |
| MAIL 4 (vidéo, 20,7 s) | Éditeur près de la sélection (≈ 4 s), aperçu en haut, outils à gauche, suggestions avec compteur décroissant à droite (5 → 1), panneau qui se resserre ; insertion d'un bouton depuis la palette (≈ 15–18 s) |
| CONTACT 1              | Bandeau identité + actions, coordonnées à gauche, activité au centre, informations à droite                                                                                                                  |
| CONTACT 2              | Portrait de groupe composé, +N, logo du canal en bas à droite                                                                                                                                                |
| CONTACT 3              | En-tête d'organisation, détails légaux, contacts clés                                                                                                                                                        |
| CONTACT 4              | Bandeau récapitulatif et barre d'onglets horizontale                                                                                                                                                         |
| CONTACT 5              | Annuaire en grille, quatre cartes par rangée, tri / filtre / vue groupés                                                                                                                                     |
| CONTACT 6              | Réseau en grappes colorées, liens fins, légende                                                                                                                                                              |
| CONTACT 7              | Liste contextuelle à gauche, grand panneau arrondi, onglets en pilules, dégradé doux (sans score commercial)                                                                                                 |
| MESSAGERIE 1           | Rail, second menu (canaux, messages), liste avec recherche et tri, fil avec bulles bleues sortantes et grises entrantes, éditeur en bas                                                                      |

## 8. Ce qui demandera l'accord ou une action d'Alex plus tard

Rien n'est demandé à cette étape. À venir, dans l'ordre où ça se présentera :

1. Étape 02 : mise à jour de l'agent de relève sur le Mac (`agent.py update`) quand `releve.py` lira les deux sens,
   les groupes et l'historique.
2. Étape 05 : vérifier sur le Mac que la version de Beeper Desktop expose l'état de lecture et le marquage lu.
3. Étape 07 : l'envoi depuis SYLAS demande, par plateforme, un droit supplémentaire (Slack `chat:write`, jeton Beeper
   avec actions sensibles). Sans lui, « Copier le brouillon » et « Ouvrir dans l'application » restent la voie.
4. Étape 09 : choisir un fournisseur de cartes et de géocodage compatible avec le budget de 10 € par mois.
5. Étape 04 ou 10 : sources publiques des comptes annuels (Belgique : BCE et Centrale des bilans), conditions
   d'accès à vérifier avant toute intégration.
