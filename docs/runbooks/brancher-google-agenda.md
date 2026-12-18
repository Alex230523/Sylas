# Brancher Google Agenda

Quand : pour voir et modifier un agenda Google dans SYLAS (lot 20), ou quand un agenda Google affiche « À réautoriser ». Compter 10 minutes la première fois.

Il faut l'**application Google déjà créée pour Gmail** ([runbook Gmail](brancher-gmail.md), étape 1). Pas de nouvelle application, pas de nouvelle adresse de retour : l'agenda revient par la même (`/api/mail/oauth/retour`).

## 1. Ouvrir l'agenda à l'application, chez Google

Sur [console.cloud.google.com](https://console.cloud.google.com), projet `SYLAS` :

1. **API et services › Bibliothèque** : chercher **CalDAV API** → **Activer**. Sans elle, Google refuse l'accès et SYLAS le dit au retour.
2. **Google Auth Platform › Accès aux données** : ajouter les portées `https://www.googleapis.com/auth/calendar` (lire et écrire les agendas) et `https://www.googleapis.com/auth/userinfo.email` (connaître l'adresse du compte, pour ne pas le brancher deux fois). Enregistrer.
3. Rien d'autre : le client OAuth et son adresse de retour ne changent pas.

Pour le Workspace de Prêt, l'application est déjà approuvée par l'administrateur pour Gmail ([runbook Gmail](brancher-gmail.md), étape 3) ; si Google affiche « Accès bloqué », y ajouter l'accès à l'agenda.

## 2. Brancher l'agenda

1. SYLAS → **Réglages › Agenda** → panneau **Google Agenda** (connexion récente demandée : se reconnecter si besoin).
2. Choisir le **contexte par défaut** (Prêt pour le Workspace, Tigerstorm pour le compte du club…) → **Brancher un agenda Google**.
3. Chez Google : choisir le compte, passer l'avertissement « application non validée » (**Paramètres avancés › Accéder à SYLAS**), **laisser cochée** la case de l'agenda → **Continuer**.
4. Retour sur Réglages › Agenda : « Agenda Google branché ». Les calendriers du compte apparaissent dans le tableau **Calendriers**, et la première synchronisation commence dans la minute.

Si la page de Google ne s'ouvre pas (Safari), le lien « Ouvrir la page de Google » apparaît sous le bouton.

SYLAS ne demande que l'agenda : un jeton d'agenda ne lit pas les mails, même si le compte est aussi branché dans Réglages › Mails.

## 3. Vérifier

- **Agenda** : les événements du compte Google sont dans la semaine.
- Créer un événement de test dans SYLAS, sur un calendrier Google (choisir le calendrier par défaut dans le tableau **Calendriers** si besoin) : il apparaît dans Google Agenda en quelques secondes.
- **Connecteurs** : « Google Agenda (…) » est « OK ».

## En cas de problème

- **« Google refuse l'accès à l'agenda : active l'API CalDAV »** : étape 1.1, puis recommencer.
- **« Google n'a pas donné l'accès à l'agenda »** : la case de l'agenda a été décochée chez Google. Recommencer en la laissant cochée.
- **`redirect_uri_mismatch`** : l'adresse de retour du client Google n'est pas exactement celle de Réglages › Mails ([runbook Gmail](brancher-gmail.md)).
- **« À réautoriser » au bout d'une semaine** : l'application Google est restée « en test » ; la publier ([runbook Gmail](brancher-gmail.md), étape 1.6), puis **Reconnecter** dans le panneau Google Agenda.
- **« À réautoriser » après un changement de mot de passe Google** : Google révoque les jetons ; **Reconnecter**.
- **Conflit** : comme pour Apple Calendar, la version de Google est gardée et l'envoi apparaît dans **Envois vers les agendas**.

Débrancher : couper le connecteur dans **Connecteurs**, puis retirer l'accès de SYLAS sur [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

### Si « Brancher » échoue (plan unique 06)

Chaque échec dit quoi faire, le bouton redevient cliquable et ce qui était saisi reste :

- **« reconfirme ton identité »** (connexion de plus de 30 minutes, avant ou au retour de Google) : cliquer « Reconfirmer mon identité » (Face ID), puis rebrancher. La protection des 30 minutes ne change pas.
- **« SYLAS ne répond pas »** : vérifier Tailscale, puis réessayer.
- **« HTTP 502 »**, **« Réponse inattendue »** ou **« n'a pas rendu l'adresse »** : recharger la page, puis rebrancher.
- **« pas la page de Google »** : SYLAS a refusé de quitter la page vers une autre adresse ; recharger, puis rebrancher. Si cela se répète, ne pas insister et le signaler.
