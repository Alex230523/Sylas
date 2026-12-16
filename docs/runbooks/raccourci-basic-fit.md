# Raccourci « Arrivée à la Basic-Fit »

Quand : une fois par salle fréquentée. Décision : [ADR 0028](../decisions/0028-sport-apple-sante-et-strava.md).

En arrivant à la salle, une automatisation de l'app **Raccourcis** prévient SYLAS. SYLAS note une séance **à confirmer** avec la séance suivante de la rotation (A, B, C…) et répond une phrase à afficher : « Séance B — Tirage. Bonne séance ! » (avec « Version allégée proposée » après une mauvaise nuit). La séance enregistrée par la montre la confirme seule ; sinon, un clic dans SYLAS (Sport, ou la page Aujourd'hui).

L'iPhone doit être sur Tailscale (VPN à la demande) pour joindre SYLAS.

## 1. Créer un jeton « Sport »

1. SYLAS → **Réglages › Raccourcis iOS** (connexion récente demandée).
2. Nom de l'appareil : `iPhone d'Alex (salle)` ; Portée : **Sport (arrivée à la salle)** → **Créer un jeton**.
3. Copier le jeton dans Bitwarden (« SYLAS — Basic-Fit »), puis **J'ai copié le jeton**.

Ce jeton ne permet **que** de noter une arrivée.

## 2. Créer l'automatisation

App **Raccourcis** → onglet **Automatisation** → **+** :

1. **Arrivée** → **Lieu** : la Basic-Fit (adresse exacte) ; choisir **Exécuter immédiatement** (sans demande de confirmation).
2. **Nouvelle automatisation vide**, puis les actions :
   - **Obtenir le contenu de l'URL** :
     - URL : l'adresse « arrivée » de **Réglages › Sport** (`https://sylas.<tailnet>.ts.net/api/capture/sport`) ;
     - Méthode : **POST** ;
     - En-têtes : `Authorization` = `Bearer ` suivi du jeton ;
     - Corps de la requête : **JSON**, champ `lieu` = `Basic-Fit Liège` (le nom affiché dans SYLAS et le journal).
   - **Obtenir la valeur du dictionnaire** : clé `message`.
   - **Afficher la notification** : la valeur obtenue.
3. Une automatisation par salle (le champ `lieu` change).

## 3. Vérifier

- À l'arrivée (ou en lançant l'automatisation à la main), la notification dit la séance du jour.
- **Sport** : « Arrivée à Basic-Fit Liège à 18:02 — séance B — Tirage : à confirmer. »
- Après la séance : la séance de la montre (Health Auto Export) prend sa place, faite. Sans montre : **Séance faite** (durée facultative) ou **Pas de séance**.

## À savoir

- Deux arrivées à moins de 3 heures sont la même visite (la zone se déclenche parfois deux fois) : la réponse dit « Arrivée déjà notée ».
- La séance de la montre confirme une arrivée notée jusqu'à 4 heures avant son début, ou 30 minutes après.
- Une arrivée écartée ne fait pas avancer la rotation.
- 10 arrivées par minute au plus par jeton ; iPhone perdu : **Révoquer** le jeton ([téléphone perdu](telephone-perdu.md)).
