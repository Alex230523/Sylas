# Brancher Garmin

Quand : pour voir dans SYLAS ce que mesure ta montre Garmin. Compter 10 minutes. Décision d'Alex (17 décembre 2026) : le gros par Apple Santé, l'API de Garmin seulement pour la Body Battery et la variabilité cardiaque, **sans jamais compter deux fois**.

## Le principe : une seule valeur par jour et par mesure

| Mesure                                 | Chemin                                                           |
| -------------------------------------- | ---------------------------------------------------------------- |
| Séances, sommeil, pas, pouls au repos  | Garmin Connect → **Apple Santé** → Health Auto Export → SYLAS    |
| Body Battery                           | **API personnelle de Garmin** → SYLAS                            |
| Variabilité cardiaque (VFC) de la nuit | **API personnelle de Garmin** → SYLAS (passe devant Apple Santé) |

SYLAS garde une valeur par jour et par mesure, et note d'où elle vient. Pour la Body Battery et la VFC, la valeur de Garmin passe devant : un envoi d'Apple Santé du même jour ne la remplace pas. Une séance n'arrive que par Apple Santé ; Strava, lui, reste un affichage à part.

## 1. Garmin → Apple Santé (sur l'iPhone)

1. App **Garmin Connect** → **Plus** (ou ta photo) → **Paramètres** → **Applications connectées** → **Apple Santé**.
2. Autoriser l'écriture des **activités** (séances), du **sommeil**, des **pas**, de la **fréquence cardiaque** (dont le pouls au repos) et du **poids** si tu te pèses avec Garmin.
3. Rien à changer dans Health Auto Export : il envoie déjà Apple Santé à SYLAS ([brancher-apple-sante.md](brancher-apple-sante.md)).

Si une autre app écrit les mêmes mesures dans Apple Santé (une balance, un iPhone porté), Apple Santé choisit lui-même la source prioritaire (**Santé › Parcourir › la mesure › Sources de données et accès**) : mets la montre Garmin en tête.

## 2. La clé de l'API personnelle (Body Battery et VFC)

1. Sur connect.garmin.com (le site, connecté à ton compte) : la page **Personal API Key** → **Create Key** → accepter les conditions → choisir la durée (30, 90, 180 jours ou un an) → **Create**.
2. La clé ne s'affiche **qu'une fois** : la copier dans Bitwarden (« SYLAS — Garmin »).
3. SYLAS → **Réglages › Sport** → panneau **Garmin** (connexion récente demandée) → coller la clé → **Brancher Garmin**. SYLAS l'essaie avant de la garder, chiffrée.

Garmin t'écrit environ une semaine avant la fin de la clé : en créer une nouvelle, puis **Remplacer la clé** dans le même panneau.

## Vérifier

- **Santé › Mesures** : la courbe **Body Battery (Garmin)** et la VFC des derniers jours (le premier passage relit 14 jours).
- **Connecteurs** : « Garmin » est « OK ». Il passe toutes les six heures, avec trois requêtes au plus : l'API de Garmin bloque au-delà de quelques dizaines par jour.

## En cas de problème

- **« Clé refusée par Garmin »** : clé mal copiée, supprimée ou expirée. En créer une nouvelle.
- **Garmin « À réautoriser »** : la clé a expiré ou a été supprimée dans Garmin Connect. Nouvelle clé, puis **Remplacer la clé**.
- **« Garmin limite les lectures pour aujourd'hui »** : trop de requêtes ce jour-là (d'autres outils utilisent peut-être la même clé). SYLAS réessaie au passage suivant.
- **Rien dans Santé › Mesures après un passage « OK »** : la réponse de Garmin n'avait pas la forme attendue. L'API personnelle n'a pas de documentation publique hors du compte : la lecture est tolérante, mais à confirmer sur ton compte. Le signaler pour adapter `src/connectors/garmin.ts`.

Débrancher : couper le connecteur dans **Connecteurs**, puis supprimer la clé dans Garmin Connect (ses jetons cessent aussitôt de fonctionner).
