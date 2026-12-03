# Recette du lot 06 — Mémoire de vie

## 1. Vérifié automatiquement (3 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing), branche `lot-06-memoire-de-vie` :

| Contrôle                                  | Commande                                                          | Résultat                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                                   | Aucune erreur                                                                                                                                                                                                                                                                                                                                                                                                       |
| Tests unitaires                           | `npm test`                                                        | 27 fichiers, 265 tests réussis (27 nouveaux : pays et noms d'Immich, dates et état d'un voyage, checklist, photos par jour local et par ville, plafond et couverture, client Immich, fichiers et `Range` de la carte ; objectifs et rythme, cadre de l'année, saisons, lecture d'une réservation validée, encadrement du mail, proposition refusée si mal formée, prompts du carnet, de l'idée du mois et du cadre) |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                                        | 28 fichiers, 300 tests réussis (27 nouveaux : `voyages.integration.ts` contre un faux Immich, `hall-of-fame.integration.ts` contre un faux Claude)                                                                                                                                                                                                                                                                  |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)                         | Réussie ; 11 pages et 25 routes API ajoutées ; MapLibre, PMTiles et le style Protomaps chargés par la seule page Carte                                                                                                                                                                                                                                                                                              |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                                | 42 tests réussis, deux fois de suite (5 nouveaux) ; aucune violation WCAG 2.2 AA sur Voyages, fiche d'un voyage, Carte, Lieux, Hall of Fame, Billets, Bucket list, Objectifs, Frise, Récap, Réglages › Photos et carte, Assistant                                                                                                                                                                                   |
| Carte dessinée                            | `SYLAS_E2E_MAP_DIR=<dossier> npm run test:e2e -- --project lot-6` | Réussi sur un fond d'essai au format Protomaps : PMTiles lu par morceaux (`206`), icônes du thème servies, pins visités et prévus, bulle d'un pin qui mène au voyage, aucune erreur de page. Relevé et corrigé au passage : la feuille de MapLibre, chargée après celle de SYLAS, rendait la bulle blanche (texte illisible, contraste 1,16) et les boutons de la carte blancs                                      |
| Données de démonstration                  | `npm run demo:seed` ×2                                            | Lisbonne (deux étapes, vol, concert, carnet), Japon à préparer (checklist, budget), une idée de voyage, deux billets de sortie, une bucket list avec une ligne cochée, trois objectifs, un trophée à soi et quatre gagnés par la vraie règle, récap et idée du mois ; la seconde exécution ne crée rien                                                                                                             |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`)             | Voyages, fiche d'un voyage, Carte, Lieux, Hall of Fame, Billets, Objectifs, Bucket list, Frise, Récap et Réglages › Photos et carte conformes au design HUD ; sur iPhone, les panneaux s'empilent. Relevé et corrigé : une coche de la bucket list ne bougeait qu'au rafraîchissement de la page                                                                                                                    |
| Dépendances                               | `npm audit --omit=dev`                                            | Trois nouvelles dépendances (voir la note du lot) ; 0 vulnérabilité dans ce qui part en production                                                                                                                                                                                                                                                                                                                  |
| Intégration continue (pull request n° 32) | GitHub Actions                                                    | Pull request n° 32 : trois jobs verts (run 47124139115) : vérifications (lint, types, tests unitaires et d'intégration, migrations, construction), bout en bout (Playwright), images Docker avec sauvegarde, test de restauration et extraction de la photothèque d'Immich                                                                                                                                          |

Ce que les tests prouvent notamment :

- **Voyages** : un voyage a deux dates ou aucune ; la checklist type crée six tâches datées avant le départ, reliées au voyage, sans doublon ; étapes ajoutées, déplacées, retirées ; les visites d'un voyage passé sont notées et un pays n'est « découvert » qu'une fois (événement sans nom de pays) ; un lieu saisi avec une visite future ne compte pas ; les dépenses des Finances faites pendant le voyage sont proposées, reliées et déliées, comparées au budget.
- **Immich** : un serveur trop ancien ou une clé sans droits sont refusés au branchement (rien n'est gardé) ; les photos d'un voyage sont lues par curseur, gardées par leur **jour local**, regroupées en lieux ville par ville (étapes posées si le voyage n'en avait pas), avec une couverture ; relire ne crée pas de doublon et garde la couverture choisie par Alex et un lieu qu'il a retiré ; une vignette n'est servie que pour une photo connue et seulement si c'est une image ; une clé refusée fait passer le connecteur « à réautoriser » ; débrancher efface la clé.
- **Carte** : pins visités et prévus avec leurs voyages ; fichiers servis par morceaux (`206`), jamais hors de leur dossier ni sous un autre nom.
- **Carnet** : les faits (étapes, photos par jour et par ville, dépenses par catégorie, billets) partent chez Claude, jamais une photo ni une coordonnée ; le brouillon ne remplace jamais le texte d'Alex ; il attend Immich trois jours au plus, et pas du tout si Immich n'est pas branché.
- **Billets** : un billet rejoint seul le voyage de ses dates ; modifié et retiré (audit).
- **Réservation → tout se range** : un mail « billet » est lu **sans outil**, la lecture est validée, la proposition décrite par SYLAS ; au clic d'Alex, billet, événement de l'agenda, voyage créé et PDF vers Documents en une transaction ; un mail sans billet est noté comme tel ; une lecture qui échoue n'invente rien.
- **Trophées** : un trophée automatique n'est gagné qu'une fois, et un trophée retiré ne revient pas ; nouveau pays et ligne de bucket list cochée en font un, notifié seulement s'il est récent.
- **Objectifs, récap, idée du mois** : progression calculée depuis les modules, objectif atteint une seule fois ; récap de l'année, texte du cadre d'Alex jamais remplacé ; le cadre proposé par Claude le 31 décembre ; l'idée du mois choisie par Claude parmi des références données, ou par SYLAS sans IA ; la frise de vie.
- **Parcours** : voyage préparé (checklist, étape, carnet), billet rattaché, ligne de bucket list cochée puis trophée, trophée à soi, objectif atteint, frise, récap et cadre, Immich branché (faux serveur) avec photos et vignettes réelles, carte, mail de réservation lu par Claude (faux serveur) puis rangé d'un clic ; aucune violation WCAG 2.2 AA sur ces écrans.

## Limites de cette vérification

- **Immich réel** : SYLAS est vérifié contre un faux Immich qui reproduit son API 3.4 (version, clés et permissions, recherche par curseur, vignettes) ; l'installation sur le NAS, la sauvegarde de l'iPhone et une vraie photothèque restent à voir (partie 2).
- **Fond de carte réel** : la carte est vérifiée sur un petit fond d'essai au format Protomaps (zooms 0 à 4, quelques tuiles) avec les vraies polices et icônes ; le fichier du monde (environ 1 Go) se télécharge sur le NAS (partie 2).
- **Claude réel** : la lecture des réservations, le carnet, le cadre et l'idée du mois sont vérifiés contre un faux Claude ; la qualité des textes se juge sur de vrais mails et de vrais voyages.
- **Restauration d'Immich** : l'extraction (`restore-immich.sh`) est vérifiée par la CI ; le rechargement de la base d'Immich se fait à la main (runbook) et n'est pas automatisé.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 05 validées ; lot 06 déployé ([mise à jour sur le NAS](../lots/LOT-06.md#mise-à-jour-sur-le-nas)) ; worker en marche.

### Immich

- [ ] RAM vérifiée (au moins 6 Go libres) ; secret `immich_db_password` créé et rangé dans Bitwarden ; `docker compose --profile photos up -d` ([runbook](../runbooks/installer-immich.md)).
- [ ] `https://<SYLAS_DOMAIN>:8030` : compte administrateur créé ; app iPhone branchée, sauvegarde des photos lancée (en Wi-Fi, branché).
- [ ] Clé de SYLAS avec `asset.read` et `asset.view` seulement ; Réglages › Photos et carte : « Immich 3.4.0 branché ».
- [ ] La nuit suivante : la sauvegarde dit « … + Immich » ; la place restante de la Storage Box est correcte.

### La carte

- [ ] Fond du monde (zoom 8), polices et icônes posés dans `data/carte` ([runbook](../runbooks/carte-sur-le-nas.md)) ; Réglages › Photos et carte : « Installée ».
- [ ] Voyages › Carte, sur le Mac puis sur l'iPhone : fond sombre, noms en français, un pin par lieu ; un clic sur un pin ouvre son voyage.
- [ ] Wi-Fi du NAS coupé d'Internet (ou en 4G par Tailscale) : la carte s'affiche quand même.

### Voyages

- [ ] Un voyage passé avec des photos dans Immich (dates exactes) : dans l'heure, ses photos, sa couverture, ses villes en étapes ; « tout voir dans Immich » ouvre Immich.
- [ ] Les pays et lieux de ce voyage apparaissent dans Voyages › Lieux et sur la carte, avec les bonnes dates.
- [ ] Un voyage à venir : checklist type (six tâches dans Tâches, datées avant le départ), une étape, un budget ; une dépense des Finances reliée.
- [ ] Le lendemain de la fin d'un voyage (10 h) : la notification « Carnet de voyage prêt », un brouillon juste et sans invention ; le réécrire, il reste.

### Hall of Fame

- [ ] Un vrai mail de réservation (vol, concert) : une proposition « Ranger le billet… » dans l'Assistant ; la valider : billet, événement dans l'agenda, voyage (pour un vol), PDF dans Documents.
- [ ] Un mail qui n'est pas une réservation ne propose rien.
- [ ] Les trophées des pays déjà visités et des médailles du sport sont là, sans rafale de notifications.
- [ ] La bucket list (liste « Lore ») est complète ; cocher une ligne → un trophée.
- [ ] Deux ou trois objectifs de l'année ; leurs barres sont justes.
- [ ] Le 1er du mois suivant : l'idée du mois sur le cockpit, une ligne qui a du sens pour la saison.
- [ ] Le 31 décembre à 20 h : le récap de l'année et un texte de cadre gravable (huit lignes au plus), réécrit si besoin.

Signature d'Alex : ……………………… Date : ………………
