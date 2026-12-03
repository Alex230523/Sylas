# 0026 — Finances : Actual Budget tient les comptes, SYLAS lit et n'écrit que les catégories

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 04

## Contexte

Le module Finances du lot 4 doit faire arriver les transactions seules, les classer, montrer un budget par entité (Perso, Tigerstorm, Prêt), le patrimoine net et une revue du mois, et prévenir avant la fin d'un accès bancaire. Le plan directeur désigne Actual Budget pour le budget et Enable Banking pour les banques.

Refaire un logiciel de budget dans SYLAS (enveloppes, reports, règles, rapprochement) n'aurait pas de sens : Actual le fait bien, il est libre, il tourne sur le NAS et il a son application. Mais ses données ne se lisent pas par une simple API HTTP : son serveur ne fait que synchroniser des fichiers ; la lecture passe par sa bibliothèque `@actual-app/api`, qui télécharge le budget, l'ouvre dans un moteur SQLite et le garde dans un dossier.

## Décision

- **Actual Budget 26.11.0** tourne sur le NAS (profil Docker `finances`, service `actual`, données dans `data/actual`, interface sur `https://<domaine>:8020` par Tailscale seulement). Alex y crée son mot de passe, ses budgets (un par entité) et y relie ses banques par **Enable Banking** (mode restreint, pour un particulier). SYLAS ne crée aucun budget.
- **Un connecteur par budget** (`actual-budget`, identifiant `actual-<début du Sync ID>`), avec le contexte de son entité. Le mot de passe d'Actual (et, pour un budget chiffré de bout en bout, son mot de passe de chiffrement) est chiffré en base, jamais renvoyé à l'écran.
- **Le web ne charge jamais la bibliothèque d'Actual** : au branchement, il parle à l'API HTTP du serveur (`/info`, `/account/login`, `/sync/list-user-files`, `/account/logout`) pour essayer le mot de passe et lister les budgets. **Le worker seul** utilise `@actual-app/api`, chargée à la demande, un budget à la fois (la bibliothèque est un singleton de processus), dans un dossier de travail en `tmpfs` (`/run/sylas-actual`) : la copie de travail des budgets ne touche jamais le disque.
- **La version de la bibliothèque est celle du serveur** (26.11.0 des deux côtés, vérifié par un test unitaire) : un budget ouvert par une version plus récente ne se relit pas avec une plus ancienne.
- **Lecture** (toutes les 15 minutes) : comptes (solde, synchro bancaire, état), catégories, transactions (chaque part d'une ventilation, empreinte pour ne réécrire que ce qui change, 500 nouvelles au plus par passage), budget du mois en cours et du précédent. Chaque transaction devient un élément (`transaction`) du contexte de son budget : recherche ⌘K, liens. Ce qu'Actual ne connaît plus est archivé.
- **Écriture : seulement la catégorie d'une transaction**, choisie par Alex ou posée par Claude ([ADR 0027](0027-classement-par-claude.md)). Elle est appliquée tout de suite dans SYLAS et mise en boîte d'envoi ; le worker relit la catégorie actuelle dans Actual avant d'écrire : si Alex l'a changée dans Actual entre-temps, **Actual gagne** (conflit noté, rien n'est écrasé). Dix échecs : abandon et notification.
- **Synchro bancaire demandée à Actual** toutes les 8 heures par défaut (réglable, 0 pour jamais) : trois accès par jour, sous la limite de quatre des banques européennes (PSD2). Un échec est noté et notifié une fois par jour.
- **Consentements bancaires** : Actual ne dit pas quand un accès expire ; Alex note la date dans Réglages › Finances (90 jours par défaut). Le centre des connecteurs affiche la fin la plus proche ; une règle crée une tâche 14 jours avant, et une autre quand Actual dit qu'un compte doit être relié à nouveau.
- **Patrimoine net calculé**, jamais stocké : solde actuel de tous les comptes (hors budget compris) moins ce qui a bougé après chaque fin de mois.
- **Sauvegarde** : `data/actual` part chaque nuit avec le reste ; le test mensuel de restauration vérifie l'intégrité de chaque base SQLite d'Actual ; `restore-actual.sh` en extrait une copie contrôlée.

## Conséquences

- Les comptes vivent dans Actual : un budget se corrige, se rapproche et se planifie dans Actual ; SYLAS montre, classe et prévient.
- Le serveur web reste léger (pas de moteur SQLite ni de fichier de budget dans Next.js).
- Mettre à jour Actual demande de mettre à jour SYLAS dans la même version (image Docker et bibliothèque, un seul commit) ; le runbook le dit.
- Une banque qui ne passe pas par Enable Banking s'importe à la main dans Actual (fichiers CSV, OFX, CAMT) : SYLAS la lit de la même façon.

## Alternatives écartées

- **Un budget fait dans SYLAS** : des mois de travail pour refaire Actual en moins bien.
- **Enable Banking appelé directement par SYLAS** : deux chemins vers les banques, deux consentements à tenir ; Actual sait déjà le faire et range ce qui arrive.
- **Lire les fichiers SQLite d'Actual sur le disque** : format interne, sans garantie, et des écritures concurrentes avec le serveur.
- **La bibliothèque d'Actual dans le serveur web** : 40 Mo et un moteur SQLite dans chaque requête de réglage, un singleton partagé entre requêtes.
- **Firefly III, GnuCash** : moins adaptés au budget par enveloppes et sans application mobile aussi simple ; Actual est le choix du plan directeur.
