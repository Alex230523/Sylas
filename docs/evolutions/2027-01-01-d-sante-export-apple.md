# Santé : importer tout l'historique de l'app Santé d'Apple

- **Date** : 1er janvier 2027
- **Branche** : `claude/sante-import-export-apple`, partie de `main` à `038c4de6`
- **Demande d'Alex** (30/12, précisée le 01/01) : « permets-moi d'importer des données de Apple Health » — tout l'historique, depuis l'export de l'app Santé.

## Ce qui change

- Santé › Mesures › Importer : un bloc « Tout l'historique de l'app Santé d'Apple ». On y choisit `export.zip` ou le dossier `apple_health_export` décompressé.
- L'export est ouvert **dans le navigateur** : il ne quitte pas l'appareil. Seul ce que SYLAS suit part vers lui, par lots.
- Familles à cocher : pas, énergie active, mesures du corps (poids, taille, graisse, IMC, masse maigre, tour de taille, SpO₂, respiration, tension), cœur (pouls au repos, VFC, fréquence cardiaque du jour, VO2 max), pleine conscience, séances de sport avec leur tracé.
- « Vérifier sans rien importer » annonce ce qui serait ajouté ; « Importer » ajoute. Rejouable.
- Sport › Importer des courses : un bouton mène au bloc.

## Règles

- **Ne remplit que les trous** : une mesure du jour déjà là (envoi quotidien de Health Auto Export, dédoublonné par Apple) n'est jamais remplacée.
- **Pas de séance en double** : une séance déjà reçue est reconnue (identifiant, ou même sport et début à 10 minutes près) et seulement complétée. Ce rapprochement vaut maintenant aussi pour une sortie venue de l'archive Strava (avant : seulement entre sources d'Apple Santé).
- **Pas et énergie** : l'export donne les échantillons de chaque source, qui se recouvrent. Pour chaque jour, la source au plus gros total est gardée, jamais la somme. Ce n'est pas exactement le total de l'app Santé (qui dédoublonne par priorité de source) ; c'est pour cela qu'un jour déjà rempli n'est pas touché.
- **Sommeil** : compté, pas importé (les phases de plusieurs sources se recouvrent ; lot à part si besoin).
- Une sorte que SYLAS ne suit pas est listée sous son nom, sans aucune valeur. Zone santé : connexion de moins de 30 minutes, interdit aux agents.

## Comment c'est fait

- `src/domains/health/apple-export.ts` : lecteur pur, sans dépendance (navigateur). Lit `export.xml` par morceaux, rend des lots au format de Health Auto Export.
- `ingestHealthExport` (`src/domains/sport/apple-health.ts`) : options `fillOnly` et `dryRun` (point de reprise, comme l'import d'un fichier de mesures).
- `upsertHealthWorkouts` : le jumeau d'une séance reçue peut être une sortie de l'archive Strava.
- Action `health.apple_export.import`, route `POST /api/medical/import/apple` (16 Mo par lot).
- `src/components/health/apple-export-import.tsx` ; `streamZipEntry` dans `src/components/sport/zip-file.ts` (gros fichier lu en flux).
- Aucune migration, aucune dépendance.

## Vérifié sur le vrai export d'Alex (lecture seule, sur son Mac, sans afficher de valeur)

- `export.xml` de 290 Mo, 661 740 échantillons du 17/02/2020 au 30/12/2026 : lu en 1,5 seconde.
- 2 507 jours de pas, 1 071 jours d'énergie active, 4 mesures du corps (dont une taille en pieds), 176 séances dont 124 avec un tracé (tous lus, horodatés).
- Aucune donnée de cœur ni de sommeil dans cet export. Non gardé : 11 sortes (vitesse et longueur de pas, exposition au casque, étages, énergie au repos…).
- **Pas fait** : l'import lui-même dans le SYLAS d'Alex (il faut d'abord fusionner et déployer).

## Tests

- Unitaires : `tests/unit/sante-export-apple.test.ts` (découpage au milieu d'une balise, sources qui se recouvrent, unités, séance, tracé, passage par le lecteur de Health Auto Export).
- Intégration : `tests/integration/sante-export-apple.integration.ts` (trous seulement, vérification à blanc, jumeau Strava, action).
- Bout en bout : `tests/e2e/sante-export-apple.spec.ts` (projet `sante-export-apple`).
