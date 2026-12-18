# Brancher Strava (affichage seulement)

Quand : facultatif, au lot 5 ; à refaire si Strava demande de réautoriser. Décision : [ADR 0028](../decisions/0028-sport-apple-sante-et-strava.md).

Strava est **seulement affiché** dans SYLAS : les activités des 7 derniers jours (kudos, distance, lien vers Strava) et les compteurs du matériel. Le journal durable des séances vient d'**Apple Santé** ([brancher-apple-sante.md](brancher-apple-sante.md)) : sans Strava, rien ne manque au module.

Ce que l'accord de l'API Strava impose, et que SYLAS respecte : rien n'est gardé plus de **7 jours** (une tâche du worker efface chaque heure), rien n'est envoyé à **Claude** ni mis dans le journal, la recherche ou le briefing, et rien n'est montré à quelqu'un d'autre qu'Alex.

## 0. Avant de commencer

Depuis le 30 juin 2026, le niveau « Standard » de l'API Strava demande un **abonnement Strava** au développeur de l'application, ici Alex. Sans abonnement, laisser Strava débranché.

## 1. Créer l'application Strava d'Alex

1. [strava.com/settings/api](https://www.strava.com/settings/api), connecté avec le compte d'Alex.
2. Remplir :
   - **Application Name** : `SYLAS` ;
   - **Category** : celle qui convient le mieux (visualisation de ses données) ;
   - **Website** : l'adresse de SYLAS (`https://sylas.<tailnet>.ts.net`) ;
   - **Authorization Callback Domain** : le **nom de domaine seul**, tel qu'affiché dans **Réglages › Sport** (`sylas.<tailnet>.ts.net`, sans `https://` ni chemin).
3. Copier **Client ID** et **Client Secret** dans Bitwarden (« SYLAS — Strava »).

Le retour d'autorisation se fait dans le navigateur d'Alex, sur le tailnet : Strava n'a jamais besoin de joindre le NAS.

## 2. Donner l'application à SYLAS

1. SYLAS → **Réglages › Sport › Strava** (connexion récente demandée).
2. Coller **Client ID** et **Client Secret** → **Enregistrer l'application**. Le secret est chiffré en base et n'est plus jamais affiché.

## 3. Brancher

1. **Brancher Strava** : Strava s'ouvre et demande l'accès.
2. Laisser cochés **la lecture des activités** (« Voir les données de tes activités », privées comprises) et **le profil** (pour le matériel). SYLAS ne demande aucune écriture.
3. Retour sur Réglages › Sport : « Strava branché : la première lecture démarre dans la minute ».

Sans la lecture des activités, SYLAS refuse le branchement et retire aussitôt l'accès donné. Sans le profil, les compteurs du matériel ne s'affichent pas (« branché sans matériel »).

## 4. Vérifier

- **Sport** : le panneau « Strava · 7 derniers jours » (affiché seulement), avec « dans ton journal » quand la même séance est venue d'Apple Santé.
- **Sport › Matériel** : relier un vélo ou des chaussures au matériel Strava pour voir son compteur à côté de celui de SYLAS.
- **Centre des connecteurs** : Strava, lu toutes les 30 minutes.

## Débrancher

**Réglages › Sport › Débrancher Strava** : SYLAS retire l'accès chez Strava (`/oauth/revoke`), supprime le connecteur et efface tout le cache. Pour tout couper aussi côté Strava : strava.com → Paramètres → **Mes applications** → retirer SYLAS.

## En cas de problème

- **« À REBRANCHER »** : Strava a refusé le jeton (accès retiré, mot de passe changé) → **Rebrancher Strava**.
- **« trop de requêtes »** : limite de Strava atteinte ; la lecture reprend seule au passage suivant.
- **« Branchement de Strava interrompu : accès refusé chez Strava »** : Alex a refusé sur la page de Strava ; recommencer.
- **Retour en erreur** : vérifier que l'« Authorization Callback Domain » est exactement le domaine affiché dans Réglages › Sport.
- **Adresse de l'API** : Strava passe à `https://api-v3.strava.com` le 4 janvier 2027 (l'ancienne adresse s'arrête le 1er juin 2027) ; SYLAS suit ces dates tout seul.

### Si « Brancher » échoue (plan unique 06)

Chaque échec dit quoi faire, le bouton redevient cliquable et ce qui était saisi reste :

- **« reconfirme ton identité »** (connexion de plus de 30 minutes, avant ou au retour de Strava) : cliquer « Reconfirmer mon identité » (Face ID), puis rebrancher. La protection des 30 minutes ne change pas.
- **« SYLAS ne répond pas »** : vérifier Tailscale, puis réessayer.
- **« HTTP 502 »**, **« Réponse inattendue »** ou **« n'a pas rendu l'adresse »** : recharger la page, puis rebrancher.
- **« pas la page de Strava »** : SYLAS a refusé de quitter la page vers une autre adresse ; recharger, puis rebrancher. Si cela se répète, ne pas insister et le signaler.
