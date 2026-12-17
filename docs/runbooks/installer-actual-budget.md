# Installer Actual Budget, relier les banques et brancher SYLAS

Quand : à l'installation du lot 4, puis pour mettre Actual à jour ou changer son mot de passe. Décisions : [ADR 0026](../decisions/0026-finances-actual-budget.md) (Actual), [ADR 0027](../decisions/0027-classement-par-claude.md) (classement par Claude).

Actual Budget **tient les comptes** : budgets, catégories, règles, rapprochement. Il tourne sur le NAS, dans le profil Docker `finances`. Ses banques s'y relient par **Enable Banking** (accès en lecture, PSD2). SYLAS lit Actual, classe ce qui attend une catégorie et prévient avant la fin d'un accès bancaire.

## 1. Démarrer Actual

Dans le dossier `deploy/` du NAS :

```bash
docker compose --profile finances up -d
docker compose --profile finances logs -f actual   # attendre qu'il annonce écouter sur le port 5006
```

Puis, dans `deploy/.env`, ajouter `finances` aux profils actifs : `COMPOSE_PROFILES=documents,finances` (ou `finances` seul sans Paperless). Les commandes du rituel mensuel (`docker compose pull`, `up -d`) mettront Actual à jour avec le reste.

Le dossier `data/actual` est créé au premier démarrage ; il part dans la sauvegarde de chaque nuit.

## 2. Le mot de passe et les budgets

1. Ouvrir `https://<SYLAS_DOMAIN>:8020` (par Tailscale, comme SYLAS), **dans un navigateur** (pas l'application de bureau d'Actual, dont l'adresse `app://` est refusée par Enable Banking).
2. Choisir le mot de passe du serveur (long, gardé dans Bitwarden, élément « SYLAS — Actual Budget »).
3. Créer un budget **par entité** : « Perso », « Tigerstorm », « Prêt ». Pour chacun : ses comptes (courant, épargne, carte… ; « hors budget » pour l'épargne et les placements, qui comptent dans le patrimoine), ses catégories.
4. Facultatif : le chiffrement de bout en bout d'un budget (Réglages d'Actual). SYLAS demandera alors son mot de passe de chiffrement.

## 3. Relier les banques (Enable Banking)

Une seule fois pour le serveur :

1. Créer un compte sur [enablebanking.com](https://enablebanking.com/sign-in/), puis une application dans le panneau de contrôle (Applications) :
   - environnement **Production** ;
   - nom : « Actual SYLAS » ;
   - adresse de retour autorisée (Allowed redirect URLs) : `https://<SYLAS_DOMAIN>:8020/enablebanking/auth_callback` ;
   - liens vers une politique de confidentialité et des conditions : en entier, avec `https://` (sinon « Invalid URL »).
2. À l'enregistrement, garder l'**Application ID** et le fichier de clé téléchargé (`.pem`) : les deux dans Bitwarden.
3. L'application reste en **mode restreint** (comptes d'un particulier, usage non commercial) : y relier ses propres comptes bancaires dans le panneau d'Enable Banking ; sans cela, Actual ne montre aucune banque. Le prix de ce mode n'est pas public : le vérifier à l'inscription.
4. Dans Actual : **More → Bank Sync → Set up Enable Banking** : coller l'Application ID, téléverser le fichier de clé.

Puis, pour chaque compte d'Actual : ouvrir le compte → **Link account → Enable Banking** → pays, banque → valider auprès de la banque (itsme, lecteur de carte…). **Noter la date du jour** : l'accès est valable 90 jours au plus.

Une seule application Enable Banking par serveur : en créer une seconde coupe les comptes reliés à la première. Une banque qui n'est pas couverte s'importe à la main dans Actual (fichiers CSV, OFX ou CAMT) : SYLAS la lit de la même façon.

## 4. Brancher SYLAS

1. SYLAS → **Réglages › Finances** (connexion de moins de 30 minutes).
2. Adresse d'Actual sur le NAS : `http://actual:5006` (déjà remplie) ; adresse dans le navigateur : `https://<SYLAS_DOMAIN>:8020` (déjà proposée) ; le mot de passe d'Actual → **Essayer et voir les budgets**.
3. Cocher les budgets à suivre ; l'entité de chacun est devinée d'après son nom (Perso, Tigerstorm, Prêt), à corriger si besoin ; mot de passe de chiffrement pour un budget chiffré. → **Suivre ces budgets**. La première lecture démarre dans la minute.
4. **Accès bancaires** : pour chaque compte relié, noter la date du jour de l'étape 3 (« Accès donné le ») et sa durée (90 jours par défaut). SYLAS crée une tâche 14 jours avant la fin.
5. **Classement par Claude** : par défaut, Claude pose seul une catégorie quand il est sûr à 90 % et que le montant ne dépasse pas 500 € ; sinon il propose. Le seuil, le plafond et la synchro bancaire (toutes les 8 heures) se règlent sur la même page.

## 5. Vérifier

- **Finances** : chaque budget avec son solde ; « À classer » ; le patrimoine net sur 12 mois.
- **Connecteurs** : un connecteur « Actual · Perso » (et un par budget), à jour, avec la fin d'accès bancaire la plus proche.
- Huit heures plus tard au plus : de nouvelles transactions de la banque, sans rien faire.
- Classer une transaction dans SYLAS → la catégorie apparaît dans Actual dans la minute.
- La sauvegarde de la nuit suivante dit « dump de … octets + Paperless + Actual » ; le test de restauration du mois, « Actual : N base(s) intègre(s) ».

## Mettre Actual à jour

**Actual et SYLAS montent ensemble.** La bibliothèque d'Actual dans SYLAS (`@actual-app/api`) doit avoir la même version que le serveur : un budget ouvert par une version plus récente ne se relit pas avec une plus ancienne. Dependabot propose les deux dans la même semaine ; les fusionner **ensemble** (une seule mise à jour de SYLAS : image `actualbudget/actual-server` dans `deploy/compose.yaml` et `@actual-app/api` dans `package.json`, à la même version, vérifié par `tests/unit/deploy-images.test.ts`). Puis le déploiement habituel ([mises à jour](mises-a-jour.md)). Réglages › Finances affiche la version de la bibliothèque de SYLAS et celle du serveur.

## En cas de problème

| Symptôme                                                          | Cause probable et remède                                                                                                                                                               |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « Actual ne répond pas à cette adresse » au branchement           | Profil `finances` pas démarré (`docker compose --profile finances ps`), ou adresse fausse : `http://actual:5006`.                                                                      |
| « Actual n'a pas encore de mot de passe »                         | Ouvrir `https://<domaine>:8020` une première fois pour le choisir (étape 2).                                                                                                           |
| Budget « Mot de passe refusé » (connecteur « À réautoriser »)     | Mot de passe changé dans Actual : **Réglages › Finances › Mot de passe d'Actual**.                                                                                                     |
| « ce budget n'existe plus dans Actual »                           | Budget supprimé ou recréé dans Actual (nouveau Sync ID) : le suivre à nouveau dans Réglages › Finances, couper l'ancien connecteur.                                                    |
| « Synchro bancaire en échec » (notification)                      | Lire la raison dans Finances ; le plus souvent un accès à renouveler : [renouveler un consentement bancaire](renouveler-un-consentement-bancaire.md).                                  |
| La banque limite les synchronisations                             | Trop d'accès dans la journée (quatre au plus par banque) : espacer la synchro bancaire (Réglages › Finances), ne pas la lancer à la main dans Actual en plus.                          |
| Une catégorie choisie dans SYLAS n'arrive pas dans Actual         | Fiche de la transaction : « en route vers Actual » (le worker l'écrit dans la minute) ; un conflit (changée dans Actual entre-temps) garde celle d'Actual ; dix échecs → notification. |
| Les versions d'Actual et de SYLAS diffèrent (Réglages › Finances) | Mettre les deux à jour ensemble (ci-dessus).                                                                                                                                           |

Restaurer Actual : [restaurer.md](restaurer.md#actual-budget).
