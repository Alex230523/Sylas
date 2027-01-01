# Brancher Apple Santé (Health Auto Export)

Quand : une fois, au début du lot 5 (et après un changement d'iPhone). Décision : [ADR 0028](../decisions/0028-sport-apple-sante-et-strava.md).

Apple Santé n'a pas d'API en ligne : c'est l'app iOS **Health Auto Export** qui lit Apple Santé sur l'iPhone et envoie à SYLAS les séances et les mesures. Toute montre qui écrit dans Apple Santé convient (Apple Watch, Garmin, Withings…). L'iPhone doit être **sur Tailscale** et **déverrouillé** pour qu'un envoi parte : iOS ne garantit pas l'heure exacte.

## 1. Créer un jeton « Apple Santé »

1. SYLAS → **Réglages › Raccourcis iOS** (connexion récente demandée).
2. Nom de l'appareil : `iPhone d'Alex (Apple Santé)` ; Portée : **Apple Santé (séances et mesures)** → **Créer un jeton**.
3. Copier le jeton tout de suite dans Bitwarden (« SYLAS — Apple Santé »), puis **J'ai copié le jeton**.

Ce jeton ne permet **que** d'ajouter des séances et des mesures : rien lire, rien modifier d'autre. Un jeton « Capture » ou « Sport » est refusé sur cette porte.

## 2. Installer Health Auto Export

App Store : **Health Auto Export – JSON+CSV**. Au premier lancement, autoriser la lecture d'Apple Santé pour : Entraînements, Sommeil, Variabilité de la fréquence cardiaque, Fréquence cardiaque au repos, Poids, Pas, Minutes de pleine conscience, Énergie active, VO2 max (plan unique 12). Les automatisations demandent l'offre payante de l'app (comptée dans le budget du plan directeur) : vérifier son prix dans l'App Store.

## 3. Deux automatisations « REST API »

Écran **Automations** → nouvelle automatisation, une **par type de données** (l'app le demande) :

| Réglage       | Séances                                                                     | Mesures                                                                                                                                                                        |
| ------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Type          | REST API                                                                    | REST API                                                                                                                                                                       |
| URL           | l'adresse « Apple Santé » de **Réglages › Sport** (`…/api/capture/sante`)   | la même                                                                                                                                                                        |
| Headers       | `Authorization` = `Bearer ` suivi du jeton                                  | le même                                                                                                                                                                        |
| Data Type     | **Workouts**, Export Version : la plus récente                              | **Health Metrics**, filtrées : Sleep Analysis, Heart Rate Variability, Resting Heart Rate, Heart Rate, Weight & Body Mass, Step Count, Mindful Minutes, Active Energy, VO2 Max |
| Export Format | JSON                                                                        | JSON                                                                                                                                                                           |
| Period        | Previous 7 Days                                                             | Previous 7 Days                                                                                                                                                                |
| Aggregation   | —                                                                           | Days (une valeur par jour ; le sommeil, une nuit)                                                                                                                              |
| Sync Cadence  | 1 heure                                                                     | 1 heure                                                                                                                                                                        |
| Tracés GPS    | ne pas les inclure si l'app le propose (inutiles, ils alourdissent l'envoi) | —                                                                                                                                                                              |

« Include Workout Metadata » peut rester activé : SYLAS n'en garde que le cardio moyen et maximal. Pour la section Trek, activer aussi **« Include Route Data »** : une séance de plein air arrive avec sa trace (chiffrée dans SYLAS) et la température notée par la montre. Renvoyer sept jours chaque heure ne crée pas de doublon (chaque séance a son identifiant).

Puis **Update**, et **Export** pour un premier envoi à la main. Pour que l'envoi parte aussi sans ouvrir l'app : ajouter le widget **Automations** sur l'écran d'accueil, un par automatisation.

## 4. Vérifier

- **Réglages › Sport** : le tableau « Derniers envois d'Apple Santé » montre l'envoi (séances nouvelles ou mises à jour, mesures, ignoré) et la liste des mesures reçues.
- **Sport › Séances** : les séances, source « Apple Santé ».
- **Santé › Mesures** (zone protégée) : sommeil, VFC, pouls au repos, pas, poids des 30 derniers jours.
- **Fréquence cardiaque** (ADR 0062) : cocher **Heart Rate** dans les mesures. SYLAS garde par jour le plus bas, la moyenne et le plus haut, visibles dans Santé › Mesures. Avec des données agrégées par jour, c'est un seul point par jour.
- **Aujourd'hui › Santé et sport › Santé générale** (plan unique 12) : VO2 max, sommeil, pouls au repos, VFC, pas et poids, par semaine, mois ou année — seulement après une reconfirmation de moins de 30 minutes.
- Un envoi refusé : l'app affiche le message de SYLAS (« jeton absent, révoqué, ou sans la portée Apple Santé », « le corps n'est pas du JSON »…).

## Ce que SYLAS en fait

- Les séances deviennent le journal du sport ; une séance de musculation confirme l'arrivée à la salle notée par le [Raccourci Basic-Fit](raccourci-basic-fit.md).
- Les mesures sont **chiffrées dès l'arrivée** et ne se lisent que dans Santé › Mesures ; le worker en tire la forme du jour (un niveau et des mots, jamais un chiffre ailleurs). Rien ne part chez Claude, rien dans une notification.
- La règle « Séance adaptée à la forme » attend les mesures du matin : un envoi après le réveil (iPhone déverrouillé) suffit.

## En cas de problème

- **Rien n'arrive** : l'iPhone était-il déverrouillé et sur Tailscale ? Lancer **Export** à la main ; lire le message de l'app.
- **Envoi trop gros (10 Mo)** : vérifier que les tracés GPS sont exclus ; réduire la période.
- **iPhone perdu** : Réglages › Raccourcis iOS › **Révoquer** le jeton ([téléphone perdu](telephone-perdu.md)).
- 60 envois par minute au plus par jeton (l'app découpe un gros historique en lots).

## Balance, tensiomètre et autres appareils (ADR 0058)

Un appareil qui écrit dans Apple Santé (par son application : Renpho Health, Garmin Connect, Withings…) est suivi sans rien installer de plus dans SYLAS.

1. Dans l'application de l'appareil, activer l'écriture dans Apple Santé, puis vérifier dans l'app **Santé** de l'iPhone que la mesure y apparaît bien (Parcourir › Mensurations, ou Cœur).
2. Dans Health Auto Export, autoriser la lecture puis ajouter à une automatisation de mesures celles qui existent : **Weight & Body Mass**, **Body Fat Percentage**, **Lean Body Mass**, **Body Mass Index**, **Height**, **Waist Circumference**, **Blood Pressure**, **Blood Oxygen Saturation**, **Respiratory Rate**.
3. Pour garder **chaque pesée et chaque prise de tension à son heure**, créer pour elles une automatisation à part avec « Summarize Data » **coupé** (données non agrégées). Les autres mesures (sommeil, pas, VFC…) restent dans l'automatisation agrégée par jour.
4. Lancer un envoi à la main, puis ouvrir **Santé › Mesures** : sections « Composition corporelle », « Tension, oxygène et respiration » et « Observations à leur heure » (heure, valeur, provenance).

Sans appareil connecté (tensiomètre simple, mètre ruban) : **Santé › Mesures › Saisir une mesure**.

Ce que l'application d'un appareil n'écrit pas dans Apple Santé (masse musculaire, eau, graisse viscérale…) : exporter un CSV depuis cette application, puis **Santé › Appareils › Importer un fichier**. Tu dis ce que contient chaque colonne, tu vérifies, puis tu importes ; rien n'est écrit avant.

À savoir :

- Seul ce que l'application de l'appareil écrit dans Apple Santé arrive. Une balance à « 50 indicateurs » n'en écrit en général que quelques-uns (poids, graisse, masse maigre, IMC) ; le reste demandera un import de fichier (à venir).
- Dans « Derniers envois », la colonne **ignoré** compte ce que SYLAS n'a pas gardé : mesure inconnue, unité inconnue, valeur hors bornes, tension sans ses deux chiffres, observation que tu as retirée. Rien n'est deviné.
- Les noms de ces mesures dans l'envoi n'ont pas encore été vus sur un vrai export. Si une mesure cochée reste absente, ouvrir **Santé › Mesures › Non gardé au dernier envoi** : le nom reçu et la raison y sont écrits (sans aucune valeur). Les transmettre pour corriger l'alias.
- La graisse et la masse maigre d'une balance sont des **estimations** par impédance : SYLAS les étiquette ainsi et ne les interprète pas.

## Reprendre tout l'historique (export de l'app Santé)

L'envoi de chaque jour ne remonte pas dans le passé. Pour l'historique :

1. Sur l'iPhone : app Santé, ta photo en haut à droite, « Exporter toutes les données de santé ». Envoie `export.zip` sur le Mac (AirDrop).
2. Dans SYLAS : Santé › Mesures › Importer, bloc « Tout l'historique de l'app Santé d'Apple ». Choisis `export.zip`, ou le dossier `apple_health_export` s'il est déjà décompressé.
3. L'export est lu sur le Mac (quelques secondes) : rien n'est envoyé avant « Vérifier » ou « Importer ». Coche ce que tu veux garder.
4. « Vérifier sans rien importer » annonce ce qui serait ajouté. « Importer » ajoute.

À savoir :

- Rejouable : importer deux fois ne double rien.
- Un jour qui a déjà sa valeur la garde : l'historique ne remplit que les trous.
- Une séance déjà là (envoi quotidien, archive Strava) n'est pas doublée, elle est complétée.
- Pas et énergie : quand plusieurs sources se recouvrent un même jour, SYLAS garde la plus complète. Ce n'est pas exactement le total de l'app Santé, qui dédoublonne par priorité de source.
- Le sommeil n'est pas importé par cette voie (compté seulement). Les sortes que SYLAS ne suit pas sont listées, sans valeur.
- La page demande une connexion de moins de 30 minutes ; si elle expire en route, reconfirme et relance.
