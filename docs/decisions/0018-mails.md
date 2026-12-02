# 0018 — Mails : API Gmail et Microsoft Graph, archive locale, tri sans outil

- **Date** : 2026-12-02
- **Statut** : Acceptée
- **Lot** : 02

## Contexte

Alex a trois boîtes : le Gmail qu'il utilise pour Tigerstorm, le Google Workspace de Prêt (dont il est administrateur) et son Outlook perso (Outlook.com). Le plan directeur veut une boîte unifiée où chaque mail arrive classé (contexte, type), résumé, avec son urgence et son échéance, un brouillon de réponse proposé, et une archive locale complète. Contraintes : rien n'entre sur le NAS depuis Internet ([ADR 0009](0009-hebergement-nas-tailscale.md)) ; un mail est une donnée non fiable (injection de prompt, HTML hostile, pixels espions) ; aucune réponse ne part sans le clic d'Alex.

## Décision

**Un connecteur par compte, sur les API des fournisseurs (Gmail API, Microsoft Graph), autorisé par OAuth avec l'application d'Alex ; une archive locale ; un tri en deux temps (règles, puis Claude Haiku sans outil) ; un affichage isolé ; une boîte d'envoi.**

- **Autorisation** : Alex crée une application OAuth chez Google et chez Microsoft (runbooks [brancher-gmail](../runbooks/brancher-gmail.md), [brancher-outlook](../runbooks/brancher-outlook.md)) et colle identifiant et secret dans Réglages › Mails (`oauth_apps`, secret chiffré). Connexion d'un compte : code d'autorisation + PKCE (S256) + `state` à usage unique (empreinte en base, 10 minutes). Le retour se fait sur `https://<SYLAS>/api/mail/oauth/retour` par le navigateur d'Alex (Tailscale) : le fournisseur n'a jamais besoin de joindre le NAS. Portées minimales : `gmail.modify` (lire, ranger, envoyer ; jamais supprimer définitivement) ; `Mail.ReadWrite`, `Mail.Send`, `User.Read`, `offline_access` chez Microsoft.
- **Synchronisation** (cadre des connecteurs, [ADR 0006](0006-connecteurs.md)) : premier import par tranches (les plus récents d'abord, 24 mois par défaut, réglable par compte), puis seulement les changements (Gmail : `history` ; Graph : requêtes `delta` par dossier). Un historique expiré relance un rattrapage des 7 derniers jours.
- **Archive locale** : chaque mail devient un élément `mail` (titre = objet, contexte du compte) et une ligne `mail_messages` (en-têtes, texte, HTML borné, pièces jointes décrites mais pas téléchargées). Un mail supprimé chez le fournisseur reste dans SYLAS, marqué comme tel. Recherche plein texte en français dans le texte des mails.
- **Tri** (`src/domains/mail/triage.ts`) : 1) règles sans IA : un envoi de masse sans mot qui compte (facture, commande, billet, échéance…) est une newsletter ; 2) sinon Claude Haiku, **sans aucun outil**, mail entre balises, réponse en JSON validé par Zod : type (à faire, info, facture, billet, commande, newsletter), urgence 1 à 4, contexte, résumé d'une phrase, échéance et sa raison, réponse attendue, colis repéré, demande d'un utilisateur d'une app repérée. Au premier import, seuls les mails des 7 derniers jours passent par l'IA. Une panne : le mail reste « en attente » (nouvel essai à 5 min, 30 min, 2 h, puis « échec », bouton « Trier avec l'IA »). Une correction d'Alex est définitive et nourrit le jeu de test ([ADR 0017](0017-ia-claude.md)).
- **Le tri ne fait que classer** : ce qui en découle (tâche, colis, demande dans le méga hub, rangement des newsletters, digest) est fait par les règles du centre d'automatisations, chacune avec son interrupteur et son journal ([ADR 0020](0020-automatisations.md)).
- **Affichage** : le HTML est nettoyé (liste blanche, sanitize-html : ni script, ni formulaire, ni style externe) et servi par `/api/mails/[id]/html` dans une iframe `sandbox` sans scripts ni origine, avec une CSP qui bloque tout chargement extérieur ; les images distantes (pixels espions) ne se chargent que si Alex clique « Afficher les images ».
- **Réponses** : Claude Sonnet peut proposer un brouillon (avec une consigne d'Alex) ; Alex le relit, le corrige et clique « Envoyer ». La réponse part par une **boîte d'envoi** (`mail_outbox`) traitée par l'étape `push` du connecteur, sous le même verrou que sa lecture. Un envoi n'étant pas idempotent, après une réponse perdue SYLAS vérifie chez le fournisseur que le mail n'est pas déjà parti (Message-ID chez Gmail, brouillon disparu chez Outlook) avant de renvoyer ; nouveaux essais à 1, 5, 15, 60, 240 minutes, puis « échec » et « Réessayer ». « Suivre la réponse » crée une tâche en attente et propose une relance après 5 jours.

## Conséquences

- La boîte unifiée, la recherche et l'assistant fonctionnent sur la copie locale, sans interroger les fournisseurs.
- Les jetons d'accès et de rafraîchissement sont chiffrés avec les secrets du connecteur ; l'audit ne contient jamais d'adresse ni de jeton. Débrancher un compte efface les jetons ; les mails déjà importés restent.
- Envoyer une réponse ne demande pas de connexion récente (le lot 0 l'envisageait) : ce serait une reconnexion toutes les 10 minutes pour répondre à ses mails. La protection est la session (passkey + TOTP), le clic « Envoyer » sur un brouillon relu, et la trace de chaque envoi (événement `mail.reply_queued`, audit). Brancher ou débrancher une boîte, enregistrer une application OAuth, eux, demandent une connexion récente.
- Une application Google « en test » donne des jetons valables 7 jours : il faut la **publier** (runbook). Le Workspace de Prêt doit faire confiance à l'application dans sa console d'administration. Le secret d'une application Azure expire (24 mois au plus) : la règle « Secrets qui expirent » prévient 30 jours avant.
- Le stockage grandit avec l'archive (texte et HTML bornés, pièces jointes non téléchargées) : à surveiller dans la santé du système (disque).

## Alternatives écartées

- **IMAP / SMTP** : protocole commun, mais OAuth y est plus laborieux, la synchronisation incrémentale moins fiable (pas d'équivalent simple à `history` ou `delta`) et l'envoi doit recopier le mail dans « Envoyés ».
- **Transférer les mails vers une boîte de SYLAS** : demanderait d'ouvrir le NAS à Internet ou un relais externe ; les réponses ne partiraient pas de la bonne adresse.
- **Un seul compte Google pour tout** : le Workspace de Prêt a ses propres règles d'administration ; un connecteur par compte garde les contextes et les droits séparés.
- **Afficher le HTML directement dans la page** : même nettoyé, un mail pourrait casser la mise en page ou tenter du CSS hostile ; l'iframe isolée coupe court.
- **Laisser l'IA créer tâches et tickets elle-même** : elle aurait des outils d'action en lisant un contenu non fiable ; les règles, elles, ne lisent que le résultat validé du tri.
