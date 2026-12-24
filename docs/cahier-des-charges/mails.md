# Mails + tri IA

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 2   | 4/5        | 5/5     | Livré, en recette (lot 02) | `mails`     |

Une boîte unifiée pour les trois adresses d'Alex, où chaque mail arrive déjà classé, résumé et relié.

## Fonctionnalités

- Boîte unifiée Outlook perso + Gmail (Tigerstorm) + Google Workspace (Prêt). — **Livré** (un connecteur par compte, [ADR 0018](../decisions/0018-mails.md)).
- Classement par contexte et par type (action, info, facture, billet, commande, newsletter). — **Livré** (règles pour les envois de masse, Claude Haiku sinon).
- Urgence, résumé en une ligne, échéance extraite. — **Livré**, plus « réponse attendue », colis et demande d'utilisateur repérés.
- Brouillon de réponse proposé (envoi seulement après validation). — **Livré** (Claude Sonnet, avec une consigne ; « Suivre la réponse »).
- Archive locale complète. — **Livré** (24 mois par défaut, réglable par compte ; recherche dans le texte).
- Vues : À traiter, Boîte, Newsletters, Factures, Billets, Commandes, Envoyés, Tout ; filtre par compte. — **Livré**.
- Corriger le tri d'un mail. — **Livré** (définitif ; nourrit le jeu de test du tri).
- Demandes d'Alex du 17 décembre 2026 : dans « À traiter », les mails des personnes du carnet de contacts passent en tête (badge « Contact ») ; un expéditeur — une adresse ou tout un domaine — se relie à une casquette (un projet) depuis un mail ou Réglages › Mails : ses mails déjà là et à venir portent cette casquette, avant la proposition de l'IA ; la fenêtre d'un projet mène à ses mails (`/mails?casquette=…`). — **Livré**.

- Lot 20 : ce qui attend Alex dans Slack — messages privés sans réponse, mentions oubliées — rejoint « Qui attend quoi » dans Aujourd'hui, avec « + Tâche » et « Ignorer ». Lecture seule. — **Livré** ([runbook](../runbooks/brancher-slack.md)). Depuis le 19/12/2026, Slack appartient au module [Messages](messages.md).
- 19/12/2026 : un branchement Gmail ou Outlook qui échoue dit à quelle étape (application, autorisation, profil, enregistrement) et quoi vérifier ; le 403 de débit de Gmail ne se confond plus avec un manque de permission. — **Livré**.

- Communication V7, étape 02 (21/12/2026) : le référentiel des 22 catégories, commun à Mails et Messages (`communication_categories`), et les catégories d'un mail (`mail_categories`, plusieurs par mail, provenance et validation). Les quatre vues Factures, Billets, Commandes et Newsletters y sont reprises ; un choix d'Alex prime et une catégorie décochée ne revient pas. Ce sont des vues : rien ne bouge chez le fournisseur. — **Livré** (modèle, action `mail.categories.set`, tests ; menu à l'étape 04).
- Communication V7, étape 05A (21/12/2026) : les Mails en trois colonnes — menu des vues (compte ; Important, qui ne compte que les étoiles posées à la main ; Boîte de réception, sans newsletters ni promotions sauf d'un expéditeur favori ; À traiter ; projets existants ; 22 catégories en cinq sections repliables mémorisées ; Envoyés, Brouillons, Archives, Indésirables, Corbeille, Tous les mails), liste par conversation (compte + fil, jamais par l'objet), extrait par défaut ou résumé de l'IA, Tous / Lus / Non lus, gestes au survol (Important, Lu / Non lu, Archiver, Aperçu) qui n'ouvrent rien, fil ouvert à droite. Lecture synchronisée : un mail devient lu quand son contenu est affiché et visible, dans SYLAS puis chez Gmail ou Outlook ; « Non lu » et l'étoile suivent le même chemin ; jamais d'accusé de lecture. Les anciennes vues Factures, Billets, Commandes et Newsletters répondent toujours (ce sont des catégories). — **Livré**.
- Communication V7, étape 05B (21/12/2026) : sélection multiple (case, Maj, Cmd / Ctrl, Échap) et menu contextuel (clic droit, « … », Maj+F10, appui long) qui n'ouvrent rien ; corbeille et restauration chez Gmail et Outlook ; chaque geste réversible est fait dans SYLAS tout de suite et part chez le fournisseur après 20 secondes, le temps de « Annuler », même après un rechargement ; mise en attente d'une conversation jusqu'à un moment choisi (instant exact montré, jamais dans le passé), vue « En attente », retour une fois — une réponse la fait revenir aussitôt. — **Livré**.
- Communication V7, étape 11A (24/12/2026) : « Classer… » range ce fil, cette adresse ou tout le domaine dans un projet ou une catégorie, en disant d'abord combien de mails changent, sans toucher un choix fait à la main, avec annulation ; « Signaler comme spam » et « Ce n'est pas du spam » (20 secondes pour annuler) ; « Bloquer… » une adresse ou un domaine (jamais les siens, jamais un domaine partagé) ; « Se désabonner… » ouvre la page au clic ou prépare un mail, sans jamais agir seul ; gestes sur « tous les résultats » jusqu'à 500 conversations ; règles et blocages se retirent dans Réglages › Mails.
- Communication V7, étape 11B (24/12/2026) : SYLAS suggère « Important » avec ses motifs (critique, échéance dans les trois jours, ou contact favori, très proche ou qui a un rôle dans le projet du mail ET qui demande quelque chose). Valider pose l'étoile ; Ignorer, ou retirer une étoile ici ou chez le fournisseur, écarte ces motifs pour le fil. Une suggestion n'entre ni dans Important ni dans son compteur. Le poids du contact compte aussi dans l'ordre d'Aujourd'hui › À traiter.
- Communication V7, étape 07A (22/12/2026) : la fenêtre de rédaction d'un nouveau mail (bouton « Nouveau mail ») — flottante en bas à droite (600 × 560, redimensionnable, Réduire / Agrandir / Fermer en gardant), plein écran sur téléphone ; plusieurs brouillons, onglets regroupés au-delà de trois, qui survivent à un changement de module et à un rechargement ; De, À, Cc / Cci, Objet, Projet (existant seulement) ; enregistrement automatique avec révision (une autre fenêtre n'est jamais écrasée). Le bouton cliquable de bout en bout : « /bouton », le + en marge, « Insérer un bouton » ; panneau avec aperçu en direct, texte, destination HTTPS absolue (domaine affiché, Copier, Tester le lien), plein ou contour, couleurs et contraste, alignement, taille, largeur ; Modifier, Tester le lien, Dupliquer, Monter, Descendre, Supprimer, glisser par la poignée, annuler la dernière manipulation ; aperçu ordinateur, téléphone (390 px) et 320 px, version texte. Envoi : HTML et texte de la même révision (multipart chez Gmail, corps HTML chez Outlook), vrai lien sans réécriture ni suivi, une seule fois. — **Livré** (nouveaux mails ; réponses et transferts dans la fenêtre, les 17 capacités, signatures, versions et assistant : suite de l'étape 07).
- Communication V7, étape 07B, première partie (22/12/2026) : l'éditeur enrichi du nouveau mail — barre de mise en forme (style du bloc, gras, italique, souligné, barré, lien ; « Plus d'outils » : taille, couleur, style du paragraphe, alignement, insertions), titres, listes à puces et numérotées (Entrée, sortie, Tab), liens à libellé et destination distincts (https, mailto, tel), commandes « / » filtrées (jamais sur une adresse ou une date), tableau simple (en-têtes, lignes, colonnes, alerte de débordement), séparateur, encadré, citation, poignée de bloc (glisser, clavier, menu tactile, annulation), collage nettoyé ; rendus HTML et texte de la même révision. — **Livré** (images, pièces jointes, réponses et transferts, voie texte seul : seconde partie de 07B).
- Communication V7, étape 07B, seconde partie (22/12/2026) : Répondre, Répondre à tous et Transférer ouvrent la fenêtre de rédaction (fil et page du mail ; la zone de réponse en texte de la page disparaît) ; une réponse part du compte qui a reçu le mail, dans le fil, et reprend le brouillon ouvert ; la citation du message d'origine ou du message transféré est protégée ; « Suivre la réponse » dans la fenêtre ; le brouillon proposé par l'IA s'ouvre dans la fenêtre. Compte proposé selon le projet et les destinataires, conflit montré, choix manuel jamais remplacé. Contrôles avant envoi calculés en local (pièce promise, compte inhabituel, politesse, prénom, jour / date, montant, réponse large, contenu privé). Compte texte seul : aperçu dégradé et accord explicite. — **Livré** (pièces jointes et images : suite de 07B).
- Communication V7, étape 07B, dernière partie (22/12/2026) : « Joindre un fichier » (limites du compte : 18 Mo chez Gmail ; 3 Mo par fichier et 18 Mo en tout chez Outlook), images dans le texte (« Plus d'outils › Image » ou « /image » : texte alternatif, largeur proportionnelle, alignement ; elles partent dans le mail, jamais par une adresse publique), pièces du mail transféré reprises et retirables, aperçu avec images et pièces identifiées ; la barre de mise en forme passe dans la barre du bas, avec Envoyer et Joindre. — **Livré** (signatures et versions : 07C ; assistant : 07D).
- Communication V7, étape 07C (22/12/2026) : signatures complète et courte par compte et par projet existant (Réglages › Mails), proposées selon le projet, les destinataires et le fil, avec motif, choix manuel et retouche pour un mail jamais écrasée ; une seule signature, avant la citation. « Versions » de chaque brouillon : heure, origine, nature ; comparaison, restauration en nouvelle version sans destinataires, pièces ni compte ; variante d'une autre fenêtre gardée. — **Livré** (assistant : 07D).
- Communication V7, étape 07D, première partie (22/12/2026) : assistant de rédaction dans la fenêtre des mails — corrections locales pendant la frappe (soulignées par catégorie, compteur, liste, « Tout corriger » avec aperçu), panneau sur une sélection (passage éditable, Corriger, Reformuler, Raccourcir, Clarifier, ton, Traduire, Développer, liste ou paragraphes, synonymes), IA seulement après accord (destination et coût affichés), avant et après, styles et liens gardés au remplacement. — **Livré** (réponse dans Messages : 07D, seconde partie).
- Communication V7, étape 10A (23/12/2026) : vue « En attente de réponse » — destinataires et leur état, délai par projet puis par fil, relance en brouillon, réponse partielle, absence et échec de livraison distingués ; « Réponse possible » sur une messagerie, à trancher par Alex. — **Livré** ([note](../evolutions/2026-12-23-e-v7-reponses-attendues.md)).
- Communication V7, étape 10B (23/12/2026) : « Transformer en… » vers neuf destinations, avec lien retour et sans doublon. — **Livré** ([note](../evolutions/2026-12-23-f-v7-transformer-a-traiter.md)).

## Données et connecteurs

API Gmail (Gmail du club, Workspace de Prêt) et Microsoft Graph (Outlook perso), autorisés par OAuth avec l'application d'Alex ([runbook Gmail](../runbooks/brancher-gmail.md), [runbook Outlook](../runbooks/brancher-outlook.md)) ; Claude ([ADR 0017](../decisions/0017-ia-claude.md)).

## Automatisations

| Automatisation                  | Déclencheur → résultat                                                                                                         | Lot | État                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --- | -------------------------------------------------------------------------------- |
| Tri des mails                   | Mail reçu → type, urgence, contexte, résumé, échéance, réponse attendue                                                        | 2   | Livré (worker, toutes les 2 min et dès qu'un mail arrive)                        |
| Newsletters en digest           | Newsletters et notifications → sorties de la boîte, résumées dans un digest du vendredi                                        | 2   | Livré (« Newsletters en digest » ; « Ranger les newsletters » coupée par défaut) |
| Colis et retours                | Mails de commande et d'expédition → colis attendus sur le cockpit ; rappel avant la fin du délai de retour de 14 jours         | 2   | Livré                                                                            |
| Demandes utilisateurs → tickets | Mail d'un utilisateur de Prêt ou de Volte → ticket dans le hub, avec priorité, réponse type proposée et lien vers sa fiche CRM | 2   | Livré (demande dans le méga hub, priorité, lien au mail) ; fiche CRM : lot 3     |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `mail` (Mail), `parcel` (Colis).

## Liens avec les autres modules

Tâches (« Mail → tâche », « En attente de réponse », « Tâche fermée par l'action »), Méga hub (demandes d'utilisateurs), Assistant (mails à traiter, lire un mail), Cockpit (mails à traiter, colis), CRM (lot 3), Documents (factures, lot 3), Voyages (réservations, lot 6), Finances (lot 4).

## Notes

Sécurité : un mail est une donnée non fiable (injection de prompt). L'IA qui trie n'a **aucun outil d'action** ; elle classe, et les règles du centre d'automatisations agissent sur le résultat validé. Claude ne reçoit jamais d'IBAN, de numéro de carte ni de papier d'identité (masquage automatique). Le HTML est affiché nettoyé dans une iframe isolée ; les images distantes ne se chargent qu'à la demande.

## Points ouverts

- Pièces jointes : décrites (nom, taille) ; depuis le lot 3, « Ranger » une pièce jointe PDF ou photo la télécharge et la range dans Documents (coffre ou Paperless).
- Réponse type pour une demande d'utilisateur : le brouillon se propose depuis la fiche du mail (« Proposer une réponse », ouvert dans la fenêtre de rédaction depuis V7 07B) ; depuis le lot 3, la fiche du mail montre la fiche CRM de l'expéditeur (ou « Ajouter aux contacts »).

## Contrat du module

Détail technique : [src/domains/mail/README.md](../../src/domains/mail/README.md).

- **Tables** (migration 0011) : `oauth_apps`, `oauth_states`, `mail_messages`, `mail_triage`, `mail_drafts`, `mail_outbox`, `parcels` ; `mail_bill_payments` (migration 0063, plan unique 21 : une facture notée payée dans SYLAS, statut local).
- **Événements émis** : `mail.received`, `mail.triaged`, `mail.reply_queued`, `mail.sent`, `mail.send_failed`, `mail.archive_requested`, `parcel.updated`, `mail.bill_paid` (plan unique 21, sans montant ni tiers), plus `item.*` du socle (dont `item.updated` : traité, brouillon, tri relancé) et `connector.sync_*`.
- **Événements écoutés** : aucun directement ; les règles du centre d'automatisations écoutent `mail.triaged`, `mail.received` et `mail.sent`.
- **Écrans** : `/mails` (vues, comptes, recherche, colis), `/mails/[id]` (tri, actions, éléments liés, contenu, réponse), `/mails/digest`, Réglages › Mails, widgets « Mails à traiter » et « Colis » du cockpit.
- **Routes** : `/api/mails/[id]` (traité), `/triage` (corriger), `/triage/relance`, `/draft` (proposer, enregistrer, supprimer), `/send`, `/archive`, `/html`, `/payee` (facture payée, plan unique 21), `/tache` (tâche liée au mail, jamais deux fois, plan unique 22) ; `/api/parcels/[id]` ; `/api/mail/oauth-apps`, `/api/mail/accounts`, `/api/mail/accounts/[id]`, `/api/mail/oauth/retour`.
- **Connecteurs** : `src/connectors/gmail.ts` (+ `google/`), `src/connectors/outlook.ts` (+ `microsoft/`), `src/connectors/oauth.ts`, `src/connectors/mail-accounts.ts`.
- **Tests** : `tests/unit/mail.test.ts`, `tests/integration/mail.integration.ts` (faux Gmail et faux Graph), jeu de test du tri `tests/unit/ai-eval.test.ts` (+ `npm run ai:eval`), parcours E2E « mails » et « fiche d'un mail ».
- **Recette** : [VERIFICATION-02.md](../recette/VERIFICATION-02.md).
