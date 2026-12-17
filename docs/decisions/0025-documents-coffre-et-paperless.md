# 0025 — Documents : un coffre chiffré dans SYLAS, Paperless-ngx pour le reste

- **Date** : 2026-12-03
- **Statut** : Acceptée ; durée de la connexion récente portée à 30 minutes par [0053](0053-connexion-recente-30-minutes.md)
- **Lot** : 03

## Contexte

Le module Documents du lot 3 range les papiers d'Alex : carte d'identité, passeport, permis, documents médicaux, mais aussi factures, contrats, garanties et courrier administratif. Il doit prévenir avant une expiration, accepter une pièce jointe de mail ou une photo prise sur l'iPhone, et retrouver un document par son contenu.

Paperless-ngx fait très bien l'OCR, le classement automatique et la recherche plein texte, mais garde les fichiers en clair sur le disque. Les papiers d'identité et les documents de santé méritent mieux.

## Décision

- **Deux rangements** :
  - le **coffre de SYLAS** pour les papiers d'identité et les documents de santé (et tout ce qu'Alex veut y mettre) : le fichier est chiffré par l'application (AES-256-GCM, même clé que les champs, format binaire `encryptBytes`, contexte `document:<id>:content`) et gardé dans PostgreSQL, donc dans chaque sauvegarde ; nom de fichier et titre aussi ; l'élément d'un document de santé s'appelle « Document médical ». 20 Mo au plus par fichier ;
  - **Paperless-ngx** (sur le NAS, profil Docker « documents ») pour les factures, contrats, garanties et l'administratif : OCR et classement par Paperless, une fiche dans SYLAS (titre, correspondant, type, étiquettes, date).
  - Une contrainte de la base interdit un papier d'identité ou un document de santé dans Paperless.
- **Ce qui appartient à SYLAS, quel que soit le rangement** : la catégorie, la date d'expiration et son délai de rappel, le contexte, les liens. La synchronisation ne les écrase jamais. La règle « Documents qui expirent » crée une tâche « Renouveler » (sans titre pour la santé), une seule par date d'expiration.
- **Ouvrir le coffre** (fichier, nom, titre de santé) demande une connexion de moins de 10 minutes ; chaque ouverture est notée à l'audit. Supprimer un document du coffre **efface** le fichier et ses noms (l'élément reste archivé pour l'historique) ; les sauvegardes déjà faites le gardent jusqu'à leur expiration.
- **Connecteur `paperless`** (API REST version 10, Paperless-ngx 3.0 ou plus récent, jeton d'API chiffré en base) :
  - lecture des seuls documents modifiés (`modified__gt`, avec 10 minutes de relecture pour ne rien perdre), par pages de 100, 20 pages par passage ;
  - toutes les 6 heures, la liste complète des identifiants repère les documents supprimés dans Paperless (élément archivé) et rattrape un document manqué ; une liste vide n'est jamais crue ;
  - envoi des fichiers (formulaire multipart avec longueur exacte), puis suivi de la tâche de Paperless jusqu'au document ; un doublon est relié au document existant ; un refus est noté, notifié sans titre, et « Réessayer » le renvoie.
  - « Ouvrir » un document Paperless depuis SYLAS passe par SYLAS (le jeton reste côté serveur) ; seuls un PDF ou une image s'affichent, tout autre type est téléchargé.
- **File d'import** (`document_imports`) pour ce qui arrive de l'extérieur :
  - pièce jointe d'un mail : « Ranger » sur la fiche du mail ; le **connecteur du compte mail** télécharge le fichier (étape `push`, il a déjà le jeton du fournisseur) ;
  - photo ou PDF d'un Raccourci iOS (« Range ce ticket ») : jeton de **portée « documents »** qui ne permet que de déposer, jamais de lire, jamais une catégorie sensible.
  - Le **type réel** du fichier est vérifié sur ses premiers octets (PDF, JPEG, PNG, WebP, HEIC) ; le type annoncé n'est jamais cru. Le fichier en attente est chiffré (contexte propre à l'import), effacé dès que le document est rangé ; les imports finis disparaissent après 90 jours, les échecs après 30.
- **Déploiement** : Paperless-ngx 3.5.1 et Valkey (file de tâches) dans le profil `documents` ; sa base est une base à part (`paperless`, rôle à part qui ne peut pas ouvrir celle de SYLAS) dans le PostgreSQL de SYLAS. La sauvegarde nocturne la dumpe avec celle de SYLAS et envoie aussi ses fichiers (`data/paperless/media`) ; le test de restauration mensuel restaure sa base et compte ses fichiers ; `restore-paperless.sh` la restaure pour de vrai dans une base neuve, échangée avec l'actuelle en une transaction. Interface sur `https://<domaine>:8010`, par Tailscale seulement.

## Conséquences

- Un dump, une sauvegarde ou le disque du NAS ne révèlent aucun papier d'identité ni document de santé sans la clé de SYLAS ; les fichiers de Paperless, eux, sont en clair sur le volume chiffré du NAS et dans les sauvegardes restic chiffrées.
- La recherche dans le contenu des factures et contrats se fait dans Paperless ; SYLAS cherche dans les titres, correspondants et étiquettes.
- Sans Paperless branché, tout va au coffre : le module marche dès le premier jour.
- Une base de plus dans le même PostgreSQL : une seule base à surveiller et à mettre à jour, au prix d'un couplage (une mise à jour majeure de PostgreSQL concerne les deux).

## Alternatives écartées

- **Tout dans Paperless** : papiers d'identité et documents médicaux en clair sur le disque, lisibles par toute personne qui ouvre Paperless.
- **Tout dans le coffre de SYLAS** : pas d'OCR ni de classement automatique ; refaire Paperless n'a pas de sens.
- **Fichiers du coffre sur le disque** (chiffrés) plutôt qu'en base : une sauvegarde de plus à tenir cohérente avec la base ; la base reste petite pour un usage personnel (20 Mo par fichier au plus).
- **SQLite pour Paperless** : sauvegarde à chaud délicate (fichier ouvert pendant la copie) ; le dump PostgreSQL est éprouvé par le test de restauration.
- **Envoyer les pièces jointes à Paperless par son propre relevé de mails** : il faudrait lui donner l'accès aux boîtes mail ; SYLAS a déjà ces accès et ne lui envoie que ce qu'Alex choisit.
