# Sécurité

Quatre règles du plan directeur : **rien n'est exposé, tout est chiffré, chaque action est tracée, la sauvegarde hors site est testée.** Ce document dit comment le code et le déploiement les appliquent, et ce qui reste à faire par Alex.

## Ce qu'on protège, contre qui

| Menace                                               | Protection                                                                                                                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quelqu'un sur Internet                               | Aucun port ouvert : SYLAS n'écoute que dans le tailnet (Tailscale + Caddy, `deploy/compose.yaml`)                                                                          |
| Un appareil volé ou un ami sur le Wi-Fi de la maison | Connexion obligatoire : passkey (Face ID) ou mot de passe **+** code TOTP ; sessions de 12 h ; alerte « nouvel appareil »                                                  |
| Un proche qui retire un disque du NAS                | Dossiers chiffrés par UGOS Pro ; champs sensibles chiffrés en plus par SYLAS (clé hors de la base)                                                                         |
| Une sauvegarde volée                                 | restic chiffre avant l'envoi ; mot de passe du dépôt seulement dans Bitwarden et dans un secret du NAS                                                                     |
| Un site piégé qui pousse le navigateur à agir (CSRF) | Vérification de l'en-tête `Origin` sur toute modification ; cookies `SameSite=Lax`, `HttpOnly`, `Secure`                                                                   |
| Un script injecté (contenu de mail affiché)          | CSP stricte à nonce par requête (`src/proxy.ts`) ; corps des mails nettoyé et affiché dans une iframe `sandbox` sans script, images distantes bloquées                     |
| Un mail piégé qui manipule l'IA                      | Contenu externe entre balises ; l'IA qui le lit n'a aucun outil d'action ; l'assistant ne propose plus rien après l'avoir lu ; toute action sortante attend un clic d'Alex |
| Une facture d'IA qui s'emballe                       | Plafond mensuel vérifié avant chaque appel (coût maximal), alerte à 80 %, limite de dépense aussi chez Anthropic                                                           |
| Une erreur de manipulation                           | Journal d'audit en ajout seul, journal d'événements immuable, sauvegardes avec test de restauration mensuel                                                                |

## Accès réseau

- Le NAS n'expose rien : pas de redirection de port sur la box, UPnP coupé, UGREENlink et services cloud du fabricant désactivés (à faire par Alex, [runbook d'installation](runbooks/installer-sur-le-nas.md)).
- Tailscale est la seule porte : double authentification sur le compte Tailscale, règles d'accès par appareil.
- Caddy termine HTTPS avec le certificat `*.ts.net` délivré par Tailscale (`deploy/Caddyfile`) et pose HSTS. Les en-têtes `X-Forwarded-For` reçus de l'extérieur sont remplacés : l'adresse vue par SYLAS est la vraie adresse Tailscale de l'appareil.
- La base n'est joignable que depuis le réseau Docker interne ; aucun port PostgreSQL n'est publié.
- `/api/health` est la seule route sans session : elle ne renvoie que `ok`/`stale`, jamais une donnée.

## Identité ([ADR 0008](decisions/0008-authentification.md))

- **Un seul propriétaire** : l'inscription publique de Better Auth est coupée (`/sign-up/email` → 404) ; le compte d'Alex se crée une fois sur `/installation` avec `SYLAS_SETUP_TOKEN` ; l'index `user_single_owner` refuse un deuxième propriétaire même en SQL direct.
- **Proches (lot 16, [ADR 0046](decisions/0046-membres-et-espaces-partages.md))** : cinq au plus, seulement par un lien d'invitation à usage unique créé par Alex (empreinte SHA-256 en base, 7 jours, 10 essais par adresse en 10 minutes). La base fixe le rôle (trigger `user_role_guard`) : un proche ne devient jamais propriétaire, même en SQL direct. Passkey ET second facteur exigés comme pour Alex. Toute route d'Alex répond 403 à un proche (`requireOwnerApi`), toute page d'Alex le renvoie vers `/proches`. Inviter, ouvrir un espace ou retirer un accès demande une connexion récente et reste interdit à toute IA.
- **Espaces partagés (lot 16, partie 2)** : un proche n'appelle que les actions qui déclarent un espace qu'Alex lui a ouvert, au niveau ouvert ; ses espaces sont relus en base à chaque action, page et route (`memberAction`, `requireMemberApi`, `requireMemberSpace`). Une IA n'agit jamais au nom d'un proche. Chaque espace lit ses données par un seul fichier qui choisit les colonnes visibles : dans les Livres, ni les envies, ni les notes, ni la note, ni l'état de lecture, ni à qui un livre est prêté. Dans le Calendrier, seuls les calendriers qu'Alex partage (aucun par défaut ; action interdite à toute IA, connexion récente), et jamais les notes ni les invités. Dans la Maison, lumières, prises, ventilateurs, chauffage, volets et lecteurs seulement : ni serrure, ni alarme, ni porte, ni fenêtre, ni présence (même en lecture), ni scène ni script ; `runHomeService` repose la question à chaque geste d'un proche, 30 gestes par minute. Dans Streameo, seulement les profils qu'Alex relie au proche (action interdite à toute IA, connexion récente) ; un proche n'oublie que ses propres lectures. Dans Vacances, seulement les voyages qu'Alex partage avec lui (action interdite à toute IA, connexion récente) : itinéraire, checklist et photos de ces voyages (la route des vignettes refuse toute autre photo), jamais le budget, les dépenses ni le carnet.
- **Connexion quotidienne par passkey** (Face ID, Touch ID), découvrable et avec vérification biométrique exigée.
- **Secours : mot de passe toujours suivi du code TOTP** ou d'un des 10 codes de récupération à usage unique. Le mot de passe seul n'ouvre aucune session.
- Le cockpit ne s'ouvre qu'avec **passkey ET TOTP configurés** (`requireOwnerPage`).
- Sessions de 12 h sans activité (`SYLAS_SESSION_HOURS`), prolongées au plus tous les quarts d'heure, sans cache dans le cookie (une session fermée l'est immédiatement).
- **Connexion récente** (moins de 10 minutes) exigée pour ajouter une passkey, lister les sessions, enregistrer une clé Claude ou une application OAuth, brancher ou débrancher une boîte mail, une application du méga hub ou GitHub, ouvrir le dossier de santé ou le coffre (lot 3), brancher Actual Budget ou changer son mot de passe (lot 4), lire les mesures d'Apple Santé, enregistrer l'application Strava, brancher ou débrancher Strava (lot 5), brancher ou débrancher Immich (lot 6), et plus tard pour l'export complet (`requireOwnerApi({ recentAuth: true })`). Envoyer une réponse à un mail ne la demande pas (contrairement à ce que prévoyait le lot 0) : une reconnexion toutes les 10 minutes rendrait la boîte inutilisable ; l'envoi reste un clic explicite sur un brouillon relu, dans une session passkey + TOTP, et chaque envoi est tracé ([ADR 0018](decisions/0018-mails.md)).
- Limitation des tentatives en base : 5 essais par minute pour le mot de passe et les codes ; verrouillage du second facteur après 10 échecs (15 minutes).
- **Connexion inhabituelle** : une session ouverte depuis une adresse jamais vue envoie une alerte sur l'iPhone (`src/lib/auth/sign-in-alerts.ts`).
- **Accès d'urgence** : uniquement depuis la console du NAS (`npm run owner:recovery`), tracé et signalé ([runbook](runbooks/acces-d-urgence.md)).

## Données

- **Secrets jamais dans Git** : `.env.local` en développement ; sur le NAS, un fichier par secret dans `deploy/secrets` (dossier 700), monté en lecture seule dans `/run/secrets` et lu via `NOM_FILE`. Copie de chaque secret dans Bitwarden ([runbook clés et secrets](runbooks/cles-et-secrets.md)).
- **Chiffrement des champs sensibles** ([ADR 0007](decisions/0007-secrets-et-chiffrement.md)) : AES-256-GCM, trousseau de clés avec rotation (`SYLAS_ENCRYPTION_KEYS`), contexte lié à l'emplacement (un secret chiffré pour un connecteur ne se déchiffre pas pour un autre). Au lot 00 : les secrets des connecteurs. Au lot 2 : la clé Claude, les secrets des applications OAuth, les jetons des boîtes mail, les clés des applications du méga hub et le jeton GitHub. Au lot 3 : le contenu du dossier de santé (champ par champ), les fichiers du coffre des documents (format binaire, `encryptBytes`), leurs titres et noms de fichiers, les fichiers en attente d'import, les identifiants des contacts iCloud et le jeton de Paperless. Au lot 4 : le mot de passe d'Actual Budget et le mot de passe de chiffrement d'un budget chiffré. Au lot 5 : les mesures d'Apple Santé (une valeur par sorte et par jour), le texte du journal et la journée photographiée, le secret de l'application Strava et ses jetons. Au lot 6 : la clé d'API d'Immich.
- **Journal d'audit** en ajout seul : PostgreSQL refuse `UPDATE`, `DELETE` et `TRUNCATE` sur `audit_log`. On y trouve connexions, réglages, interrupteurs, synchronisations demandées, accès d'urgence ; jamais de secret.
- **Journal d'événements** immuable, sans contenu personnel dans les charges utiles.
- **Notifications push** : titre court et lien interne seulement ; l'écran verrouillé de l'iPhone les affiche.
- **Logs techniques** : JSON sur la sortie standard, clés ressemblant à un secret masquées (`src/lib/logger.ts`).
- **Portabilité** : export complet en formats ouverts prévu (zone sensible, connexion récente exigée).
- **Lot 1 — accès aux sources** :
  - iCloud : identifiant Apple + **mot de passe d'application** (jamais le mot de passe Apple), essayés avant d'être gardés, chiffrés dans le connecteur ; saisie avec connexion récente ([runbook](runbooks/connecter-apple-calendar.md)).
  - Parasport Manager : le lien d'abonnement contient un jeton personnel ; il est traité comme un secret (chiffré, jamais affiché ni journalisé, le message d'une erreur réseau n'est pas recopié).
  - Notion : intégration interne aux droits de **lecture seule**, secret passé par `NOTION_TOKEN_FILE` le temps de l'import, jamais écrit en base ([ADR 0016](decisions/0016-import-notion.md)).
- **Écriture vers Apple Calendar** : uniquement sur une action d'Alex, avec contrôle de version (ETag) ; en cas de conflit la version d'Apple Calendar est gardée et Alex prévenu ([ADR 0014](decisions/0014-agenda-deux-sens.md)).
- **Raccourcis iOS** : un jeton a une **portée** ; « capture » n'ouvre que `POST /api/capture` (ajouter une tâche « à trier »), 30 par minute ; « assistant » n'ouvre que `POST /api/assistant/siri` (poser une question, créer des propositions), 10 par minute. La base n'en garde que l'empreinte SHA-256 ; révocable ([ADR 0015](decisions/0015-jetons-de-capture.md)).
- **Lot 2 — IA** ([ADR 0017](decisions/0017-ia-claude.md)) :
  - tout appel passe par la passerelle (`src/ai/gateway.ts`) : clé chiffrée (ou du serveur), plafond, **masquage** des IBAN, numéros de carte, numéro de registre national, carte d'identité et passeport, journal sans contenu (`ai_calls`, audit) ;
  - un contenu externe (mail, demande d'un utilisateur) est toujours encadré (`untrusted()`) et lu par une IA **sans outil d'action** : le tri rend un JSON validé, les textes de SYLAS n'ont aucun outil, l'assistant n'a que des outils de lecture et de proposition, bloqués dès qu'il a lu un contenu externe ([ADR 0019](decisions/0019-assistant.md)) ;
  - une proposition est décrite par SYLAS (jamais par Claude) et exécutée seulement quand Alex clique « Valider ».
- **Lot 2 — mails** ([ADR 0018](decisions/0018-mails.md)) : applications OAuth d'Alex (secret chiffré), PKCE et `state` à usage unique ; portées minimales (`gmail.modify` : jamais de suppression définitive ; `Mail.ReadWrite`, `Mail.Send` chez Microsoft) ; jetons chiffrés dans le connecteur, effacés au débranchement ; l'audit ne contient ni adresse ni jeton. Une réponse ne part que sur « Envoyer ». Le corps HTML est nettoyé (sanitize-html) et servi avec une CSP `sandbox; default-src 'none'` : ni script, ni formulaire, ni image distante sans l'accord d'Alex.
- **Lot 2 — méga hub** ([ADR 0021](decisions/0021-contrat-sylas.md)) : une clé `sylas_app_…` par application, essayée avant d'être gardée, chiffrée, jamais auditée ; l'application n'en garde que l'empreinte. SYLAS ne fait que lire, sauf la fermeture d'une tâche validée par Alex (idempotente). GitHub : jeton « fine-grained » en **lecture seule**, limité aux dépôts choisis.
- **Lot 3 — contacts** ([ADR 0023](decisions/0023-contacts-deux-sens.md)) : mot de passe d'application Apple (repris de l'agenda, ou propre aux contacts), essayé avant d'être gardé ; écriture vers iCloud seulement sur une action d'Alex, avec ETag, iCloud gagne en cas de conflit. Le message proposé par Claude ne reçoit ni adresse, ni numéro, ni note.
- **Lot 3 — santé** ([ADR 0024](decisions/0024-sante-chiffree.md)) : tout ce qui dit quelque chose est chiffré avec un contexte par ligne et par colonne ; titres génériques ; connexion de moins de 10 minutes pour le dossier, ouverture notée à l'audit ; « C'est pris » sans nom ; notifications sans nom ; journal et audit sans nom, dose ni heure de prise ; **rien n'est envoyé à Claude** (la recherche de l'assistant écarte la santé). Les tests vérifient qu'aucun nom n'apparaît en clair dans la base, le journal, l'audit ni les notifications.
- **Lot 3 — documents** ([ADR 0025](decisions/0025-documents-coffre-et-paperless.md)) :
  - papiers d'identité et documents de santé dans le **coffre** (fichier, nom et titre chiffrés ; contrainte en base : jamais dans Paperless) ; ouverture avec connexion récente, notée à l'audit ; effacement réel du fichier ;
  - le **type réel** d'un fichier est vérifié sur ses octets (PDF, JPEG, PNG, WebP, HEIC), jamais d'après le navigateur ou le mail ; un fichier est servi avec ce type, `nosniff` et `no-store` ; un fichier Paperless d'un autre type est seulement téléchargé, jamais affiché depuis l'adresse de SYLAS ;
  - envois bornés en taille **pendant** la lecture (20 Mo par fichier) ;
  - Paperless : jeton d'API essayé avant d'être gardé, chiffré, envoyé seulement à l'adresse configurée ; Paperless joignable par Tailscale seulement (`:8010`) ; sa base est à part, avec un rôle qui ne peut pas ouvrir celle de SYLAS ;
  - Raccourci « Range ce ticket » : jeton de portée **« documents »** qui ne permet que de déposer (20 par minute), jamais de lire, jamais une catégorie sensible.
- **Lot 4 — finances** ([ADR 0026](decisions/0026-finances-actual-budget.md), [ADR 0027](decisions/0027-classement-par-claude.md)) :
  - les banques ne parlent qu'à Actual (Enable Banking, accès en **lecture**, 90 jours au plus) ; SYLAS ne voit jamais un identifiant bancaire ; Actual joignable par Tailscale seulement (`:8020`), connexion par mot de passe seulement (`ACTUAL_ALLOWED_LOGIN_METHODS=password`) ;
  - mot de passe d'Actual essayé avant d'être gardé, chiffré, envoyé seulement à l'adresse configurée (sans redirection suivie) ; la session ouverte pour lister les budgets est refermée ;
  - le web ne charge jamais la bibliothèque d'Actual ; le worker garde sa copie de travail des budgets **en mémoire** (`tmpfs`), jamais sur le disque ;
  - SYLAS n'écrit dans Actual que la **catégorie** d'une transaction, après avoir relu l'actuelle (Actual gagne en cas de conflit) ;
  - Claude reçoit bénéficiaire, libellé, note, montant, date et nom du compte, **entre balises** (contenu non fiable, aucun outil) ; jamais un numéro de compte ni un solde ; la passerelle masque en plus IBAN et numéros de carte ; ce qu'il pose seul est borné (confiance, plafond) et annulable ;
  - journal et audit sans montant ni bénéficiaire.
- **Lot 5 — sport et journal** ([ADR 0028](decisions/0028-sport-apple-sante-et-strava.md), [ADR 0029](decisions/0029-journal-et-habitudes.md)) :
  - Health Auto Export : jeton de portée **« Apple Santé »** qui ne permet que d'ajouter séances et mesures (60 envois par minute, 10 Mo par envoi, borné **pendant** la lecture) ; Raccourci de la salle : jeton **« Sport »** qui ne permet que de noter une arrivée (10 par minute) ; un jeton n'ouvre que sa porte ;
  - les mesures sont chiffrées dès la réception et ne se lisent que dans la zone santé (`/sante/mesures`, connexion récente, ouverture notée à l'audit) ou par le worker ; la forme du jour n'est gardée que sous forme d'un niveau et de raisons sans chiffre ; aucune notification ne donne une mesure ;
  - Strava : application d'Alex (secret chiffré), portées en **lecture seule**, jetons chiffrés ; cache de **7 jours** purgé chaque heure ; jamais d'élément, de recherche ni d'envoi à Claude ; débrancher retire l'accès chez Strava et efface le cache ;
  - journal : texte et journée photographiée chiffrés, humeur en clair (un chiffre) ; pas de reconfirmation pour écrire (usage quotidien), mais rien chez Claude, rien dans une notification, texte non cherchable ;
  - **rien du sport ni du journal n'est envoyé à Claude** ; événements et audit sans mesure, nom de séance, note ni texte.
- **Lot 6 — voyages et Hall of Fame** ([ADR 0030](decisions/0030-voyages-immich-et-carte.md), [ADR 0031](decisions/0031-hall-of-fame.md)) :
  - Immich : clé d'API limitée à **`asset.read` et `asset.view`** (lire et afficher, jamais modifier ni supprimer), essayée avant d'être gardée, chiffrée, envoyée seulement à l'adresse configurée sans suivre de redirection ; Immich joignable par Tailscale seulement (`:8030`) ; sa base est à part ;
  - SYLAS ne garde que les **métadonnées** des photos des voyages (jour, GPS, ville, pays) ; les vignettes passent par une route qui vérifie que la photo appartient à un voyage connu, ajoute la clé côté serveur et n'accepte que des images (JPEG, WebP, AVIF, PNG ; 5 Mo au plus) : le navigateur ne voit jamais la clé ni le reste de la photothèque ;
  - carte **hors ligne** : aucun service de cartes extérieur ne voit les lieux d'Alex ; les fichiers de la carte ne sont servis que sous des noms attendus (pas de `../`), en lecture seule, par morceaux de 16 Mo au plus ;
  - mails de réservation : lus par Claude **sans aucun outil**, encadrés comme contenu non fiable, réponse validée par un schéma ; rien n'est créé avant le clic d'Alex sur la proposition ; la référence de réservation n'est pas gardée ;
  - Claude reçoit pour le carnet des faits (dates, étapes, nombres de photos, dépenses par catégorie, billets), pour le cadre de l'année des chiffres, pour l'idée du mois les titres de la bucket list : jamais une photo, une coordonnée ni un mail ;
  - événements et audit sans titre, lieu ni montant (`travel.country_discovered` ne dit même pas quel pays).
- **Lot 7 — notes et Homestead** ([ADR 0032](decisions/0032-notes-blocs-et-recherche-locale.md), [ADR 0033](decisions/0033-homestead.md)) :
  - le document d'une note est **revalidé par le serveur** bloc par bloc (liste fermée de blocs et de marques, 20 000 nœuds, 512 Ko) ; un lien n'accepte que http(s), mailto ou une adresse interne (jamais `javascript:` ni `data:`) ; une mention n'est qu'un identifiant UUID ; l'éditeur rend les libellés des suggestions par `textContent` ;
  - les notes ne sont **pas chiffrées** (elles se cherchent) : rien de sensible n'a à y être, la santé, le coffre et le journal le sont ;
  - recherche par le sens **sur le NAS** : le service d'empreintes (profil `notes`) n'a aucun port publié, ne parle qu'au web et au worker, et sa réponse est vérifiée (taille, forme, nombres finis) ; aucun texte de note ne part vers un service extérieur ;
  - mémo vocal : transcrit sur l'iPhone (l'audio ne part pas), déposé avec un jeton de portée `notes` qui **ne lit rien**, 20 mémos par minute, 256 Ko ; Claude Sonnet le lit **sans outil**, encadré comme contenu non fiable ; les tâches sont des **propositions** ;
  - alertes immobilières : lues seulement si l'expéditeur appartient à un domaine choisi par Alex (sous-domaine exact, `immoweb.be.example.test` refusé), par Claude Haiku **sans outil** ; seules des adresses http(s) et des nombres bornés sont gardés ; une annonce rangée ne déclenche rien ;
  - les dépenses d'un espace sont **lues** dans les Finances, jamais écrites dans Actual ;
  - l'import Notion lit seulement (intégration en lecture) et ne modifie jamais ce qui existe déjà dans SYLAS ;
  - événements et audit sans titre, texte, lieu ni prix.
- **Lot 8 — inventaire** ([ADR 0034](decisions/0034-inventaire.md)) :
  - la caméra ne sert qu'au scan, **dans la page** (ZXing) ; `Permissions-Policy: camera=(self)` la réserve à SYLAS ; l'image ne quitte pas l'appareil, seul l'ISBN lu part au serveur ;
  - Open Library ne reçoit **que l'ISBN**, depuis le serveur ; sa réponse est bornée (1 Mo, 10 s) et validée ; la couverture ne suit que 3 redirections vers Open Library ou archive.org en https, et n'est gardée que si ses octets sont ceux d'une image JPEG, PNG ou WebP de 500 Ko au plus ; `SYLAS_OPENLIBRARY_URL=off` coupe tout appel ;
  - couvertures et photos sont **rangées en base** et servies par SYLAS avec `nosniff` et une CSP qui interdit tout : le navigateur ne contacte jamais un site extérieur pour afficher la bibliothèque ; le type d'une image vient de ses octets, jamais de ce que le navigateur annonce ;
  - l'adresse d'une envie n'accepte que http(s) et s'ouvre avec `noreferrer noopener` ;
  - les papiers d'identité restent dans le coffre chiffré (lot 3) : l'Inventaire n'en montre que le titre et l'échéance ;
  - la notification « Prêts en retard » ne porte ni titre ni nom (écran verrouillé de l'iPhone) ; événements et audit sans titre, nom, prix ni numéro de série ; rien de l'inventaire n'est envoyé à Claude.
- **Lot 9 — maison et Streameo** ([ADR 0035](decisions/0035-maison-et-streameo.md)) :
  - Home Assistant tourne sur le NAS (profil « maison »), sur le réseau Docker (rien de publié sur le réseau de la maison), derrière Caddy :8040 et Tailscale ; il ne fait confiance qu'au réseau Docker de Caddy (`trusted_proxies`) ;
  - le jeton longue durée de SYLAS est essayé avant d'être gardé, chiffré en base, n'est envoyé qu'à l'adresse réglée (aucune redirection suivie) et jamais au navigateur ;
  - **serrures, alarme et portes motorisées (garage, portail, porte) ne se pilotent jamais depuis SYLAS** : le serveur refuse le geste quel que soit l'écran qui le demande ; tout autre geste passe une liste fermée de domaines, de services et de paramètres bornés, et n'est jamais rejoué ;
  - la copie de la maison ne garde ni `person`, ni `device_tracker`, ni `camera` (positions, images) ; les événements ne portent ni nom d'appareil ni état ;
  - Streameo envoie avec un jeton de portée « streameo » qui ne lit rien ; envois validés par schéma (100 événements, 256 Ko, 120 par minute), idempotents ; un lien « Reprendre » n'est gardé que s'il mène à l'adresse de Streameo ; ni image ni vidéo dans SYLAS ;
  - le mode absence ne fait rien sans validation d'Alex ; la réponse automatique est programmée sur les dates du voyage (portées `gmail.settings.basic`, `MailboxSettings.ReadWrite`), et une boîte Outlook d'avant le lot 9 se renouvelle avec ses seules portées accordées ;
  - rien de la maison ni de Streameo n'est envoyé à Claude ; la configuration de Home Assistant (sans son historique) est sauvegardée chiffrée avec le reste.
- **Lot 10 — plan 3D du Homestead** ([ADR 0037](decisions/0037-plan-3d-du-homestead.md)) :
  - Three.js est chargé par la seule page du plan (import dynamique) ; aucun `eval`, la politique de sécurité du contenu ne change pas ;
  - une règle d'entretien qui lance un geste de Home Assistant est vérifiée à l'écriture (`checkServiceCall`) et à l'exécution (`runHomeService`), comme un clic d'Alex : jamais serrure, alarme ni porte motorisée ; elle n'agit qu'au passage hors limites, une valeur illisible ne conclut rien, et la notification ne dit pas la mesure ;
  - les événements du plan disent la sorte d'une partie ou le réseau, jamais un nom, une mesure ou un montant ; rien du plan n'est envoyé à Claude.
- **Lot 11 — trouvailles du Homestead** ([ADR 0038](decisions/0038-trouvailles-du-homestead.md)) :
  - le partage et la dictée de l'iPhone passent par un jeton de portée « homestead » qui ne fait que **déposer** une trouvaille (rien n'est lu, la réponse ne répète pas l'envoi), 30 envois par minute, 32 Ko par envoi ;
  - l'aperçu d'un lien est lu par le NAS : **adresses IP publiques seulement**, vérifiées sur l'adresse réellement résolue à chaque connexion et à chaque redirection (pas de privé, de boucle, de lien local, de CGNAT ni de Tailscale, pas d'IPv6 qui embarque une IPv4) ; ports 80 et 443, 3 redirections, 5 secondes, 1 Mo de page ; aucun cookie ni identifiant n'est envoyé ;
  - une image d'aperçu n'est gardée que si ses octets sont un JPEG, un PNG ou un WebP (jamais un SVG), 500 Ko au plus, puis servie par SYLAS avec `Content-Security-Policy: sandbox` et `nosniff` ; `SYLAS_LINK_PREVIEW=off` coupe l'aperçu ;
  - un lien gardé est nettoyé (suivi, ancre) et refusé s'il porte un identifiant ou n'est pas http(s) ;
  - Claude Haiku propose un rangement **sans aucun outil** : le texte d'Alex, le site, le titre et la description de la page partent entre balises `<trouvaille>` (donnée non fiable), avec les noms des espaces et des besoins ; jamais l'image, les autres trouvailles ni le budget. Il ne choisit que dans des listes numérotées, et rien n'est rangé sans Alex ;
  - les événements disent le canal et la sorte, jamais un titre, un lien, un texte ou un prix ; retirer une trouvaille est audité.
- **Lot 12 — bibliothèque en 3D** ([ADR 0039](decisions/0039-bibliotheque-3d.md)) :
  - **ce qui part chez Claude change** : le titre et les auteurs d'un livre dont Open Library ne donne pas clairement le genre, entre balises `<livre>` (donnée non fiable), lus par Claude Haiku **sans outil**, qui ne choisit qu'un genre dans une liste fermée ; ni l'état de lecture, ni la note, ni l'emplacement, ni les objets. Rien n'est posé sans Alex ;
  - Open Library reçoit l'ISBN seul, une fois par livre, pour ses sujets ;
  - la couleur des dos est calculée par le navigateur à partir des couvertures servies par SYLAS (aucune image ne quitte le NAS, le serveur ne décode rien) ; il ne renvoie qu'une couleur `#rrggbb` vérifiée ;
  - les placements et les étagères sont des données du propriétaire (routes `requireOwnerApi`, même origine) ; les événements disent une sorte, une maison et un nombre, jamais un titre, un genre de livre précis ni un nom de meuble ;
  - « Chez moi » ne se planifie pas et n'a pas de réseau : une contrainte de la base et les routes le refusent.
- **Lot 12B — objets dans les meubles, déménagement** ([ADR 0040](decisions/0040-objets-meubles-demenagement.md)) :
  - **rien de nouveau ne sort du NAS** : ni Claude ni Open Library ne voient les objets, leurs catégories, leurs mesures ou le plan de déménagement ;
  - les catégories, les placements d'objets, la forme et le lien d'un meuble passent par des routes `requireOwnerApi`, même origine, schéma Zod ; un objet ne se relie qu'à un meuble par maison, vérifié en base ;
  - la photo d'un objet, posée sur sa face dans la vue 3D, est servie par la route du lot 8 (session, `nosniff`) ;
  - `inventory.categories_changed` dit une action et un niveau, jamais un nom de catégorie ; un placement d'objet ne dit ni titre ni meuble.
- **Lot 2 — services appelés depuis le NAS** : `api.anthropic.com`, `oauth2.googleapis.com`, `gmail.googleapis.com`, `login.microsoftonline.com`, `graph.microsoft.com`, `api.open-meteo.com` (coordonnées arrondies au kilomètre, rien d'autre), `api.github.com`, et l'adresse de chaque application branchée. Au lot 4, Actual appelle Enable Banking (`api.enablebanking.com`) ; SYLAS, lui, ne parle qu'à Actual sur le réseau du NAS. Au lot 5 : `www.strava.com` (jetons, révocation) et l'API de Strava (`www.strava.com/api/v3`, puis `api-v3.strava.com` en 2027). Au lot 6 : rien de nouveau dehors (Immich est sur le NAS ; la carte est un fichier posé sur le NAS). Au lot 7 : `huggingface.co`, une seule fois, pour télécharger le modèle du service d'empreintes ; ensuite rien (le texte des notes reste sur le NAS). Au lot 8 : `openlibrary.org` et `covers.openlibrary.org` (et `archive.org`, où les couvertures sont rangées), avec l'ISBN seul, quand Alex ajoute un livre. Au lot 9 : Home Assistant parle aux appareils de la maison et à leurs services (selon les intégrations qu'Alex ajoute) ; SYLAS, lui, ne parle qu'à Home Assistant sur le réseau du NAS, et aux API Gmail et Outlook déjà utilisées pour la réponse automatique. Au lot 10 : rien de nouveau dehors. Au lot 11 : **les sites des liens qu'Alex partage**, une requête par lien depuis le worker pour en lire le titre et l'image (adresses publiques seulement, voir plus haut). Au lot 12 : `openlibrary.org` aussi depuis le worker, avec l'ISBN seul, pour les sujets d'un livre déjà dans la bibliothèque. Au lot 12B : rien de nouveau dehors. Toujours en sortie : rien n'entre (Health Auto Export et les Raccourcis postent depuis l'iPhone, par Tailscale).

## Navigateur

- CSP : `default-src 'self'`, scripts avec nonce + `strict-dynamic`, `object-src 'none'`, `frame-ancestors 'none'`, `upgrade-insecure-requests` derrière HTTPS.
- `X-Frame-Options: DENY` (sauf le corps d'un mail, `SAMEORIGIN`, affiché dans SYLAS lui-même), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` restrictive : micro (dictée) et caméra (scan des livres, lot 8) réservés à SYLAS, rien pour un contenu intégré (`next.config.ts`).
- Polices servies par SYLAS (aucun appel à un CDN). Le service worker ne met rien en cache.

## Sauvegardes ([ADR 0010](decisions/0010-sauvegardes.md))

Règle 3-2-1 : la base sur le NAS (RAID 1), un dump local de 7 jours, une copie chiffrée hors site (restic → Hetzner Storage Box). Depuis le lot 3, la base de Paperless et ses fichiers font partie de la même sauvegarde ; le coffre des documents est dans la base de SYLAS (chiffré). Depuis le lot 4, les données d'Actual Budget (`data/actual`) aussi, et le test mensuel vérifie l'intégrité de chacune de ses bases. Depuis le lot 6, la photothèque d'Immich (`data/immich/library`, avec l'export de nuit de sa base, sans vignettes ; `BACKUP_IMMICH=0` pour l'exclure). Test de restauration automatique chaque mois dans un PostgreSQL jetable (bases de SYLAS et de Paperless, dont les fichiers sont comptés dans l'instantané), et restauration complète sur une machine vierge chaque trimestre ([runbook](runbooks/tester-la-restauration.md)). La santé du système alerte si une sauvegarde échoue, date de plus de 26 h, ou si aucun test n'a réussi depuis 100 jours.

## À faire par Alex (hors code)

- [ ] Compte Tailscale : double authentification, règles d'accès, appareils nommés.
- [ ] NAS : compte administrateur personnel avec double authentification, aucun compte partagé, dossiers SYLAS chiffrés, UGREENlink coupé, onduleur.
- [ ] Bitwarden : tous les secrets de `deploy/secrets`, la phrase de passe restic, les codes de récupération TOTP.
- [ ] Désigner un proche de confiance pour l'accès d'urgence ([runbook](runbooks/acces-d-urgence.md)).
- [ ] Lot 2 : limite de dépense mensuelle dans la Claude Console ; clé Claude, secrets OAuth Google et Microsoft, clés SYLAS des applications et jeton GitHub copiés dans Bitwarden.
- [ ] Lot 3 : secrets de Paperless (`paperless_db_password`, `paperless_secret_key`), mot de passe du compte Paperless et mot de passe d'application des contacts (s'il est propre) copiés dans Bitwarden.
- [ ] Lot 4 : mot de passe d'Actual Budget, mots de passe de chiffrement des budgets (s'il y en a), Application ID et fichier de clé d'Enable Banking copiés dans Bitwarden.
- [ ] Lot 5 : jetons « Apple Santé » et « Sport », Client ID et Client Secret de l'application Strava copiés dans Bitwarden ; Health Auto Export sans tracés GPS.
- [ ] Lot 6 : secret `immich_db_password` et mot de passe du compte Immich copiés dans Bitwarden ; clé d'API de SYLAS créée avec `asset.read` et `asset.view` seulement ; place de la Storage Box vérifiée pour les photos.
- [ ] Lot 7 : jeton « Notes » copié dans Bitwarden ; intégration Notion `SYLAS import` révoquée une fois l'import terminé.
- [ ] Lot 9 : mot de passe et double authentification du compte Home Assistant, jeton longue durée de SYLAS et jeton « Streameo » copiés dans Bitwarden.

## Signaler un problème

Le dépôt est public ([ADR 0051](decisions/0051-depot-public.md)) : un problème de sécurité se signale en privé, par « Report a vulnerability » dans l'onglet Security du dépôt (ou directement à Alex), jamais dans une issue ni un fichier public.
