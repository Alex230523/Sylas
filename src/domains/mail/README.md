# `src/domains/mail` — module Mails + tri IA (lot 2)

La boîte unifiée de SYLAS : l'archive locale de chaque compte (Gmail du club, Workspace de Prêt, Outlook perso), le tri de chaque mail, les réponses validées par Alex, les colis et le digest des newsletters. Cahier des charges : [docs/cahier-des-charges/mails.md](../../../docs/cahier-des-charges/mails.md). Décision : [ADR 0018](../../../docs/decisions/0018-mails.md).

TypeScript pur comme tout le cœur (ADR 0002). Les connecteurs (`src/connectors/gmail.ts`, `outlook.ts`) traduisent le format de leur fournisseur vers `NormalizedMessage` (`message.ts`) et appellent ce module dans la transaction de leur synchronisation : le module ne connaît ni Gmail ni Microsoft Graph.

## Fichiers

| Fichier            | Rôle                                                                                                                                                                                                                                                | Pur ? |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `message.ts`       | Forme commune d'un mail, types (`MailType`), libellés, limites de l'archive (texte et HTML bornés)                                                                                                                                                  | oui   |
| `addresses.ts`     | Adresses et en-têtes (RFC 5322, RFC 2047) : lire une liste d'adresses, décoder et encoder les mots encodés                                                                                                                                          | oui   |
| `html.ts`          | Nettoyage du HTML pour l'affichage (sanitize-html, liste blanche) et document de l'iframe ; HTML → texte ; retrait d'une citation                                                                                                                   | oui   |
| `mime.ts`          | Réponse au format RFC 5322 (envoi Gmail), « Re: », citation, Message-ID                                                                                                                                                                             | oui   |
| `conversations.ts` | V7 05A : la liste par conversation (compte + fil), les vues du menu (Important, Boîte, dossiers, catégories, projets), le fil complet du lecteur, les codes masqués dans les aperçus                                                                | non   |
| `reading.ts`       | V7 05A : lu, non lu et étoile, posés dans SYLAS puis mis en file pour le fournisseur ; l'inverse en attente s'annule ; état de synchronisation                                                                                                      | non   |
| `mailbox.ts`       | Archive locale : un nouveau mail = élément `mail` + `mail_messages` + ligne de tri ; changements de dossier, de drapeaux, suppression                                                                                                               | non   |
| `triage.ts`        | Tri : règles (envoi de masse), puis Claude Haiku sans outil ; correction d'Alex ; relance du tri ; corrections pour le jeu de test                                                                                                                  | non   |
| `inbox.ts`         | Lecture : vues, recherche dans le texte, fiche d'un mail, comptes, « traité », mails à échéance du jour pour le fil (`mailsDueOn`)                                                                                                                  | non   |
| `drafts.ts`        | Brouillon proposé par Claude Sonnet ou écrit par Alex ; mise en file de l'envoi (« Envoyer »)                                                                                                                                                       | non   |
| `outbox.ts`        | Boîte d'envoi traitée par le `push` du connecteur : envoi sans doublon, rangement, nouveaux essais, « Réessayer »                                                                                                                                   | non   |
| `parcels.ts`       | Colis repérés par le tri (marchand, commande, suivi, dates), état corrigé par Alex (« Marquer reçu » : deux fois = une), lecture d'un colis quel que soit son état (`getParcel`, plan unique 21), rappel avant la fin du délai de retour (14 jours) | non   |
| `bill-details.ts`  | Plan unique 21 : ce qu'une facture dit d'elle-même, lu par des règles dans le texte du mail — communication structurée et IBAN gardés seulement si leur clé est juste, montant seulement s'il est seul « à payer »                                  | oui   |
| `mail-tasks.ts`    | Plan unique 22 : la tâche liée à un mail, créée depuis sa fenêtre (titre du résumé, échéance et casquette du mail, lien « Créé depuis ») — jamais deux fois                                                                                         | non   |
| `bills.ts`         | Plan unique 21 : « Marquer payée », statut local (aucun virement, aucune transaction), une seule fois ; la sortie déjà passée par la banque retrouvée par sa communication                                                                          | non   |
| `digest.ts`        | Digest des newsletters de la semaine (Claude Haiku, sans outil)                                                                                                                                                                                     | non   |
| `attachments.ts`   | Pièce jointe d'un mail pour les autres modules (lot 3, Documents) : compte, identifiant chez le fournisseur, métadonnées                                                                                                                            | non   |
| `participants.ts`  | Adresses des mails récents et adresses d'Alex, pour l'historique des échanges du CRM (lot 3)                                                                                                                                                        | non   |

## Tables (migration 0011)

| Table                | Contenu                                                                                                                                                                                                                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `oauth_apps`         | Application OAuth d'Alex par fournisseur (identifiant, secret chiffré, fin de validité du secret)                                                                                                                                                                                                        |
| `oauth_states`       | Allers-retours d'autorisation en cours : empreinte du `state`, vérificateur PKCE chiffré, 10 minutes                                                                                                                                                                                                     |
| `mail_messages`      | Un mail par élément `mail` (clé = `items.id`) : compte, identifiants du fournisseur, fil, dossier, libellés, expéditeur, destinataires, objet, texte et HTML bornés, pièces jointes décrites, liste de diffusion, suppression chez le fournisseur                                                        |
| `mail_triage`        | Tri d'un mail : état (en attente, fait, ignoré, échec), essais, type, urgence, résumé, échéance et sa raison, réponse attendue, ce qui a été repéré (`extracted` : colis, demande), méthode (IA, règles, Alex), modèle, version du prompt, correction                                                    |
| `mail_drafts`        | Brouillons de réponse (un seul ouvert par mail) : destinataires, objet, texte, proposé par l'IA ou modifié par Alex, « Suivre la réponse », état d'envoi                                                                                                                                                 |
| `mail_outbox`        | Opérations à faire chez le fournisseur : envoyer, ranger, marquer lu ou non lu, étoile (V7 05A), corbeille et restauration (05B) ; `undo_group`, `previous_folder` et l'échéance (`next_attempt_at`) portent l'annulation de 20 s ; un envoi en attente au plus par mail ; essais et prochaine tentative |
| `parcels`            | Colis (clé = `items.id`, type d'élément `parcel`) : marchand, commande, transporteur, suivi, état, dates, fin du délai de retour, rappel envoyé                                                                                                                                                          |
| `mail_snoozes`       | (V7 05B) Conversations en attente (compte + fil) jusqu'à un instant ; propre à SYLAS, rien chez le fournisseur                                                                                                                                                                                           |
| `mail_bill_payments` | (migration 0063, plan unique 21) Une facture reçue par mail notée payée dans SYLAS : le mail et le jour. Statut local, une ligne par mail                                                                                                                                                                |

L'objet d'un mail (titre de l'élément), son résumé (`items.summary`) et son contexte sont dans `items` : ⌘K les trouve. Le texte des mails a son propre index de recherche en français.

**`mail_sender_contexts`** (migration 0050, 17/12/2026) : un expéditeur — une adresse, ou « @domaine » — relié à une casquette (`senders.ts`). À l'arrivée, ses mails prennent cette casquette (avant celle du compte) ; au tri, elle passe devant la proposition de l'IA ; relier un expéditeur range aussi ses mails déjà là. L'adresse précise passe devant son domaine. Délier ne défait rien. Événement `mail.sender_context_changed` (lié ou délié, adresse ou domaine, nombre de mails — jamais l'adresse).

Dans « À traiter », les mails des personnes du carnet (`crm_emails`) passent en tête, avant l'urgence (`knownSender`, badge « Contact » dans les listes).

## Événements

- **Émis** : `mail.received` (nouveau mail archivé), `mail.triaged` (type, urgence, méthode, réponse attendue, échéance présente, colis ou demande repérés — jamais l'expéditeur, l'objet ni le texte), `mail.reply_queued`, `mail.sent`, `mail.send_failed`, `mail.archive_requested`, `mail.managed`, `mail.undone`, `mail.snoozed` (V7 05B), `mail.read_changed` et `mail.star_changed` (V7 05A : sens, origine « vue » ou « geste », nombres — jamais l'objet), `parcel.updated`, plus `item.*` du socle (`item.updated` avec `handled`, `draft` ou `triage` quand un mail est marqué traité, son brouillon enregistré, proposé ou supprimé, son tri relancé).
- **Écoutés** : aucun. Ce qui découle du tri (tâche, colis, demande au méga hub, rangement, relance) est fait par les règles du centre d'automatisations (`src/automations/builtin.ts`), qui écoutent `mail.triaged`, `mail.received` et `mail.sent`.

## Parcours d'un mail

1. Le connecteur rapporte un mail → `applyRemoteMessage` : élément, `mail_messages`, tri « en attente » (ou « ignoré » : hors boîte de réception, tri coupé pour ce compte, reçu avant le branchement moins 7 jours) → `mail.received`.
2. Le worker (`mail-triage`, 2 minutes + réveil) → `triagePending` : règles ou Claude Haiku (JSON validé) → tri, résumé et contexte de l'élément → `mail.triaged`. Une réponse hors format : nouvel essai à 5 min, 30 min, 2 h, puis « échec ». Sans clé ou plafond atteint : le passage s'arrête, rien n'est perdu.
3. Alex ouvre `/mails/[id]` : corps HTML isolé, tri (corrigeable, définitif), éléments liés, réponse.
4. « Envoyer » → `queueReply` → `mail_outbox` → `pushMailOutbox` (étape `push` du connecteur) → `mail.sent`.

## Limites

- Pièces jointes décrites ; leur contenu n'est téléchargé que pour être rangé dans Documents (lot 3), par l'étape `push` du connecteur du compte.
- Seuls les mails des 7 derniers jours sont triés au branchement d'un compte.
- Un mail est trié une fois ; une correction d'Alex est définitive (l'IA ne repasse plus).
