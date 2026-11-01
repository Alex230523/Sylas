# Connecter Apple Calendar et Powerchair Manager

Quand : à l'installation du lot 1, après un changement de mot de passe Apple, ou quand le connecteur affiche « À réautoriser ».

## 1. Créer un mot de passe d'application Apple

iCloud refuse ton vrai mot de passe Apple aux applications tierces : il faut un **mot de passe d'application** (la double authentification du compte Apple doit être active).

1. Sur [appleid.apple.com](https://appleid.apple.com) : **Connexion et sécurité** → **Mots de passe d'application** → **+**.
2. Nom : `SYLAS`. Apple affiche un mot de passe au format `xxxx-xxxx-xxxx-xxxx`.
3. Le copier tout de suite dans Bitwarden (élément « SYLAS — iCloud CalDAV »). Apple ne le remontre plus.

## 2. Le donner à SYLAS

1. SYLAS → **Réglages › Agenda** → panneau **Apple Calendar (iCloud)**. Une connexion récente (moins de 10 minutes) est demandée : se reconnecter si besoin.
2. Identifiant Apple + mot de passe d'application → **Connecter Apple Calendar**.
3. SYLAS essaie les identifiants avant de les garder (chiffrés). En cas d'erreur « identifiants refusés » : vérifier qu'il s'agit bien du mot de passe d'**application**.
4. La liste des calendriers apparaît. La première synchronisation démarre dans la minute (le worker doit tourner).

## 3. Régler les calendriers

Dans le tableau **Calendriers** :

- **Contexte** : couleur et filtres (ex. le calendrier « Tigerstorm » → contexte Tigerstorm). Changer le contexte recolore tous ses événements.
- **Synchronisé** : « Non » cache le calendrier dans SYLAS et arrête sa lecture (rien n'est supprimé chez Apple).
- **Par défaut** : calendrier où vont les événements créés dans SYLAS quand aucun calendrier du contexte de la tâche n'existe.

## 4. Abonner SYLAS au calendrier de Powerchair Manager

1. Dans Powerchair Manager : **Calendrier** → copier le **lien d'abonnement** personnel (`https://…/api/calendar/feed/<jeton>`).
2. SYLAS → Réglages › Agenda → **Powerchair Manager** → coller le lien, contexte **Tigerstorm** → **S'abonner**.
3. Les matchs arrivent dans l'agenda (lecture seule) et reçoivent leurs tâches du modèle « Match Tigerstorm » (Réglages › Tâches) dans les 14 jours qui précèdent.

Le lien contient un jeton : SYLAS le garde chiffré. Si le jeton est régénéré dans PCM, recoller le nouveau lien ici.

## 5. Vérifier

- **Agenda** : la semaine affiche les événements de l'iPhone, aux bonnes heures, avec les couleurs des contextes.
- Créer un événement dans SYLAS → il apparaît sur l'iPhone dans la minute ; le modifier sur l'iPhone → la modification revient dans SYLAS en 10 minutes au plus (ou **Connecteurs › Synchroniser maintenant**).
- **Réglages › Agenda › Envois vers Apple Calendar** : rien en échec.

## En cas de problème

| Symptôme                                                       | Cause probable et remède                                                                                                                                             |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connecteur « À réautoriser »                                   | Mot de passe d'application révoqué ou mot de passe Apple changé (Apple révoque alors tous les mots de passe d'application) : en créer un nouveau, refaire l'étape 2. |
| Notification « changement non appliqué »                       | Le même événement a été modifié sur l'iPhone avant l'envoi : la version d'Apple Calendar est gardée. Refaire la modification si elle compte encore.                  |
| Envoi « en échec » après 10 essais                             | iCloud injoignable pendant des heures. Vérifier l'état d'iCloud, puis **Réessayer** dans Réglages › Agenda.                                                          |
| Un calendrier partagé refuse les écritures                     | Calendrier partagé en lecture seule : SYLAS le marque ainsi et l'événement créé disparaît (notification). Créer dans un autre calendrier.                            |
| Événement répété : « change ses horaires dans Apple Calendar » | Limite voulue (ADR 0014) : l'horaire d'une série ou d'une seule occurrence se change sur l'iPhone ; SYLAS modifie titre, lieu et notes.                              |
| Flux PCM « refusé »                                            | Le jeton du lien a changé dans Powerchair Manager : recoller le nouveau lien (étape 4).                                                                              |
