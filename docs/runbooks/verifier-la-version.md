# Vérifier quelle version de SYLAS tourne vraiment

**Quand :** après une mise à jour, quand un écran ne montre pas ce qui a été fusionné, ou quand Safari et l'application installée ne disent pas la même chose.

**Durée :** 5 minutes. **Risque :** aucun — tout ce qui suit est en lecture seule. Rien ne redémarre, rien ne se construit, aucun cache n'est vidé, aucun secret n'est lu.

## Ce qui peut rester en arrière

| Partie                   | Où elle vit                                 | Ce qui la met à jour                                                        |
| ------------------------ | ------------------------------------------- | --------------------------------------------------------------------------- |
| Code de la machine       | `~/SYLAS/app` (dépôt Git)                   | `git pull` dans `mettre-a-jour.sh`                                          |
| Image web                | conteneur `web`, étiquetée du commit court  | `docker compose build` puis `up -d`                                         |
| Worker                   | conteneur `worker`, une autre image         | idem ; il écrit sa version dans son battement                               |
| Base                     | migrations `db/migrations/NNNN_*.sql`       | service `migrate`, au démarrage                                             |
| Service worker           | `public/sw.js`, gardé par chaque navigateur | rechargé à chaque visite ; prend la main à la fermeture de tous les onglets |
| Serveur de développement | `npm run dev` sur le port 3000              | rien : ce n'est **pas** l'instance servie par Tailscale                     |

## 1. Sur la machine qui sert SYLAS

```bash
~/SYLAS/app/deploy/diagnostic-version.sh
```

Le script imprime un tableau **attendu / observé / verdict** (conforme, ÉCART, inconnu) :

- branche et fichiers modifiés à la main ;
- code de la machine contre le `main` de GitHub (`git ls-remote`, qui lit sans rien enregistrer) ;
- image web et worker **réellement lancés** (étiquette de l'image, date de construction) et version du worker qui bat ;
- migrations de la base, par leur **nom** seulement, dont 0049 et suivantes ; une migration « inconnue du code » veut dire que la base vient d'une version plus récente que le code ;
- modules coupés, et présence ou absence de budgets (jamais un montant) ;
- réponse de l'instance Tailscale et service worker servi, comparé à `public/sw.js` ;
- un serveur de développement éventuel sur le port 3000, signalé pour ne pas le confondre avec l'instance servie.

La base est lue dans une transaction en lecture seule (`default_transaction_read_only`). De `deploy/.env`, seule la ligne `SYLAS_DOMAIN` est lue.

**Docker fermé ou absent :** les lignes Docker disent « inconnu » ; la comparaison avec GitHub et l'instance servie continue.

## 2. Dans chaque navigateur

Ouvrir **Réglages › Système** :

- **Version servie** : le même tableau, vu du serveur web (version de l'image, workers actifs, migrations du code servi contre celles de la base, modules, budgets) ;
- **Ce navigateur** : mode d'affichage, service worker (et « une version plus récente attend »), page hors ligne en cache, copie hors ligne chiffrée — leur présence seulement.

Faire la même lecture dans les trois cas et noter les différences :

| Cas                         | Attendu                                                                                                                    |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Safari, fenêtre normale     | mode « navigateur », service worker actif si les notifications ou le hors ligne ont été activés                            |
| Safari, navigation privée   | service worker et copie hors ligne absents : normal, rien n'y est gardé                                                    |
| Application installée (PWA) | mode « application installée » ; si « une version plus récente attend », fermer l'application complètement puis la rouvrir |

Ne rien effacer pour « voir si ça règle » : la copie hors ligne est la seule copie des modifications faites sans réseau tant qu'elles n'ont pas été renvoyées.

## 3. Si un écart apparaît

La marche est réversible, sauf les migrations :

```bash
~/SYLAS/app/deploy/mettre-a-jour.sh        # aligne le code, les images et la base sur main
~/SYLAS/app/deploy/diagnostic-version.sh   # vérifie qu'il ne reste aucun écart
```

Pour revenir à la version d'avant, le script imprime la commande exacte avec le commit relevé (`git checkout <commit>`, reconstruction, redémarrage, puis `git checkout main` une fois réparé). Une migration déjà appliquée ne se défait pas : voir [restaurer](restaurer.md).

| Écart observé                         | Cause probable                                                |
| ------------------------------------- | ------------------------------------------------------------- |
| Code en retard sur GitHub             | `mettre-a-jour.sh` pas encore lancé après une fusion          |
| Image web ≠ code                      | mise à jour interrompue avant la construction                 |
| Worker ≠ web                          | ancien conteneur worker encore lancé, ou worker arrêté        |
| Migrations en attente                 | le service `migrate` a échoué : `docker compose logs migrate` |
| Migrations inconnues du code          | retour arrière du code sur une base plus récente              |
| Service worker servi ≠ `public/sw.js` | l'instance sert une autre version que le code de la machine   |
