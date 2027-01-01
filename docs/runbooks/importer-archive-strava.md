# Importer l'archive Strava (section Trek)

> Depuis le 31 décembre 2026, l'archive se dépose aussi dans SYLAS : Sport › Course › « Importer des courses » › « Archive Strava complète ». Pas besoin de dézipper ni de commande. Ce pas-à-pas reste valable pour le faire depuis le Mac.

Quand : une fois, pour mettre dans **Sport › Treks** toutes les randonnées enregistrées avec Strava avant SYLAS. Rejouable (une activité déjà importée est mise à jour, jamais doublée). Décision : [ADR 0028](../decisions/0028-sport-apple-sante-et-strava.md), complément du 17 décembre 2026.

C'est l'archive de **tes** données : rien ne part sur Internet pendant l'import, et la règle des 7 jours de l'API Strava ne s'y applique pas. Les traces sont chiffrées dans SYLAS et ne vont jamais chez Claude.

## 1. Demander l'archive à Strava

1. Sur strava.com (navigateur) : **Paramètres › Mon compte › Télécharger ou supprimer votre compte › Commencer** puis **Demander votre archive**.
2. Strava envoie un mail avec un lien (en général en quelques heures). Télécharger le `.zip` et le **dézipper** (double-clic sur le Mac) : le dossier contient `activities.csv` et un dossier `activities/`.

## 2. Essai (rien n'est écrit)

Sur la machine de SYLAS, dans `deploy/` (le dossier de l'archive est monté en lecture seule) :

```sh
docker compose run --rm -v "$HOME/Downloads/export_12345678:/archive:ro" worker \
  npm run import:strava -- --dossier /archive
```

Le script dit combien de randonnées il a trouvées, combien de traces il sait lire, et montre les 15 premières. Par défaut, seules les **randonnées** (type Strava « Hike » / « Randonnée ») sont gardées ; pour ajouter les marches : `--sports hiking,walking`. Pour les **courses à pied** : `--sports running` (ou `--sports hiking,running`).

## 3. Importer

Relancer la même commande avec `--appliquer` :

```text
Import terminé : 42 créée(s), 3 rapprochée(s) d'une séance d'Apple Santé, 0 mise(s) à jour ; 44 trace(s) enregistrée(s).
```

« Rapprochée » : la randonnée était déjà arrivée par Apple Santé (même sport, début à 15 minutes près) ; elle reçoit la trace et la température au lieu d'être doublée.

## 4. Ranger dans Sport › Treks

- Chaque randonnée a sa trace sur la carte. Pour un trek de plusieurs jours : ouvrir la fiche du premier jour → **Relier à « … »** (proposé quand l'étape suivante commence au plus deux jours après). Les nuits s'affichent en vert.
- Dans la fiche, **Compagnons** : choisir les personnes dans Contacts.
- Une erreur de regroupement : **Séparer les jours** (les séances restent).

Ensuite, supprimer l'archive dézippée de « Téléchargements » : elle contient toutes tes traces en clair.

## Les randonnées suivantes

Dans Health Auto Export, l'automatisation qui envoie les séances doit **inclure les routes** (« Include Route Data ») : chaque randonnée arrive alors avec sa trace et sa température, sans rien faire. Voir [brancher-apple-sante.md](brancher-apple-sante.md).

## Si ça ne marche pas

- « colonnes « Activity ID » et « Activity Date » introuvables » : le dossier donné n'est pas celui de l'archive (il faut celui qui contient `activities.csv`).
- Des traces « illisibles » : quelques formats rares de montres ; la randonnée est importée sans trace, avec ses chiffres.
- Fond de carte flou de près : la carte du NAS s'arrête au zoom 8 ([carte-sur-le-nas.md](carte-sur-le-nas.md)) ; les traces, elles, restent nettes. Pour plus de détail, refaire l'extraction avec un `--maxzoom` plus élevé (même runbook ; la taille double à chaque niveau).
