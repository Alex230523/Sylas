# Installer Paperless-ngx et ranger ses documents

Quand : à l'installation du lot 3, puis pour régénérer le jeton de SYLAS ou mettre Paperless à jour. Décision : [ADR 0025](../decisions/0025-documents-coffre-et-paperless.md).

Paperless-ngx range les **factures, contrats, garanties et l'administratif** : il lit le texte (OCR) et classe seul. Les **papiers d'identité et documents de santé** n'y vont jamais : ils restent dans le coffre chiffré de SYLAS. Sans Paperless, tout va au coffre : cette installation est utile mais pas obligatoire.

## 1. Les secrets

Une installation neuve les a déjà (`generate-keys` les crée avec les autres). Sur un NAS installé avant le lot 3, dans le dossier `deploy/` :

```bash
openssl rand -base64 32 | tr -d '/+=\n' > secrets/paperless_db_password
openssl rand -base64 48 | tr -d '/+=\n' > secrets/paperless_secret_key
chmod 644 secrets/paperless_db_password secrets/paperless_secret_key
```

Les copier dans Bitwarden (élément « SYLAS — Paperless »). Sans eux, `docker compose up` refuse de démarrer (« secret … not found »).

Facultatif, dans `deploy/.env` : `PAPERLESS_OCR_LANGUAGE` (`fra+eng` par défaut ; ajouter `+nld` et `PAPERLESS_OCR_LANGUAGES=nld` pour le néerlandais), `PAPERLESS_UID` / `PAPERLESS_GID` (propriétaire de `data/paperless`, commande `id` sur le NAS ; 1000 par défaut).

## 2. Démarrer Paperless

```bash
docker compose --profile documents up -d
docker compose --profile documents logs -f paperless   # attendre « Paperless-ngx is ready » (premier démarrage : 2 à 3 minutes)
```

Le service `paperless-db-init` crée la base `paperless` (et son rôle, qui ne peut pas ouvrir la base de SYLAS) dans le PostgreSQL de SYLAS, puis s'arrête : c'est normal.

Puis, dans `deploy/.env`, décommenter `COMPOSE_PROFILES=documents` : les commandes du rituel mensuel (`docker compose pull`, `up -d`) mettront Paperless à jour avec le reste.

## 3. Le compte de Paperless et le jeton de SYLAS

1. Créer le compte administrateur de Paperless :
   ```bash
   docker compose --profile documents exec paperless createsuperuser
   ```
   Nom `alex`, un mot de passe long, gardé dans Bitwarden.
2. Ouvrir `https://<SYLAS_DOMAIN>:8010` (par Tailscale, comme SYLAS) et se connecter.
3. Menu du compte → **Mon profil** → **Jeton d'authentification d'API** → flèche circulaire : un jeton s'affiche. Le copier.

## 4. Brancher Paperless dans SYLAS

1. SYLAS → **Réglages › Documents** (connexion de moins de 10 minutes).
2. Adresse sur le NAS : `http://paperless:8000` (déjà remplie) ; adresse dans le navigateur : `https://<SYLAS_DOMAIN>:8010` ; coller le jeton ; contexte des documents si tu veux (sinon aucun).
3. **Brancher Paperless**. SYLAS essaie le jeton avant de le garder (chiffré) ; la première lecture démarre dans la minute. Rebrancher plus tard (nouveau jeton, Paperless restauré) relit toutes les fiches.

## 5. Ranger des documents

- **Depuis un mail** : sur la fiche d'un mail, à côté d'une pièce jointe PDF ou photo → **Ranger** → titre, catégorie. Facture, contrat, garantie, administratif → Paperless ; papier d'identité, santé → coffre chiffré. Le fichier est téléchargé par le compte mail dans la minute.
- **Depuis l'iPhone** : Raccourci « Range ce ticket » (photo d'un ticket ou d'une garantie). Réglages › Raccourcis iOS → créer un jeton de portée **Documents**, puis suivre le mode d'emploi affiché (« Obtenir le contenu de l'URL », corps « Formulaire » avec le champ `fichier`, et si tu veux `titre` et `categorie`). Ce jeton ne permet que de déposer : jamais de lire un document, jamais un papier d'identité ni un document de santé.
- **Directement dans Paperless** (glisser-déposer dans son interface, dossier `data/paperless/consume`) : SYLAS en lit la fiche dans les 15 minutes, avec une catégorie déduite du type (Facture, Contrat, Garantie…), modifiable dans SYLAS.
- **Papiers d'identité et santé** : **Documents → Ranger dans le coffre** (connexion récente), avec la date d'expiration pour être prévenu.

## 6. Vérifier

- **Documents** : les documents de Paperless apparaissent, avec correspondant, type et étiquettes ; « Ouvrir » affiche le PDF depuis SYLAS.
- Une pièce jointe rangée depuis un mail passe « à ranger » puis « rangé » en une à deux minutes (le temps de l'OCR).
- La sauvegarde de la nuit suivante dit « dump de … octets + Paperless » (Réglages › Système, ou `docker compose run --rm backup backup.sh manual`).

## Mettre Paperless à jour

Dependabot propose les nouvelles versions de `paperless-ngx` et de `valkey` dans le rituel mensuel ([mises à jour](mises-a-jour.md)). Lire les notes de version de Paperless (migrations de sa base), faire une sauvegarde manuelle, puis le déploiement habituel ([mises à jour](mises-a-jour.md)), qui le comprend grâce à `COMPOSE_PROFILES=documents` (ou `docker compose --profile documents pull && docker compose --profile documents up -d`). SYLAS demande Paperless-ngx 3.0 ou plus récent (version 10 de l'API).

## En cas de problème

| Symptôme                                                      | Cause probable et remède                                                                                                                                                                        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « Paperless ne répond pas à cette adresse » au branchement    | Profil `documents` pas démarré (`docker compose --profile documents ps`), ou adresse fausse : `http://paperless:8000`.                                                                          |
| « jeton refusé par Paperless » / connecteur « À réautoriser » | Jeton régénéré dans Paperless : recopier le nouveau (étape 3) et refaire l'étape 4.                                                                                                             |
| « Paperless est trop ancien »                                 | Mettre Paperless à jour (version 3.0 ou plus récente).                                                                                                                                          |
| `https://<domaine>:8010` répond une erreur 502                | Paperless arrêté ou encore en démarrage : voir ses journaux (étape 2).                                                                                                                          |
| Un import reste « en échec »                                  | Lire la raison dans Documents › À ranger (fichier illisible, ni PDF ni image…) ; **Réessayer** une fois la cause réglée. Un doublon n'est pas une erreur : il est relié au document déjà rangé. |
| Paperless dit « permission denied » sur `media`               | Mauvais propriétaire de `data/paperless` : régler `PAPERLESS_UID` / `PAPERLESS_GID` sur l'utilisateur du NAS, puis redémarrer le profil.                                                        |

Restaurer Paperless : [restaurer.md](restaurer.md#paperless-ngx).
