# Brancher les contacts iCloud

Quand : à l'installation du lot 3, après un changement de mot de passe Apple, ou quand le connecteur « Contacts iCloud » affiche « À réautoriser ». Décision : [ADR 0023](../decisions/0023-contacts-deux-sens.md).

Les contacts vont **dans les deux sens** : ce que tu crées, modifies ou supprimes dans SYLAS part vers iCloud (et donc sur l'iPhone) ; ce que tu changes sur l'iPhone revient dans SYLAS toutes les 15 minutes. Ce qui est propre au CRM (étiquettes, relances, idées cadeaux, relations, échanges) reste dans SYLAS.

## 1. Le mot de passe d'application

- **L'agenda iCloud est déjà branché** (lot 1) : rien à créer, SYLAS peut reprendre le même identifiant et le même mot de passe d'application (case à l'étape 2).
- Sinon, ou pour pouvoir révoquer les contacts séparément : sur [appleid.apple.com](https://appleid.apple.com) → **Connexion et sécurité** → **Mots de passe d'application** → **+**, nom `SYLAS contacts`, copier le mot de passe (`xxxx-xxxx-xxxx-xxxx`) dans Bitwarden.

## 2. Le donner à SYLAS

1. SYLAS → **Réglages › Contacts**. Une connexion récente (moins de 10 minutes) est demandée : se reconnecter si besoin.
2. Cocher « Utiliser l'identifiant Apple et le mot de passe d'application de l'agenda », ou saisir identifiant Apple et mot de passe d'application.
3. **Brancher les contacts iCloud**. SYLAS essaie les identifiants avant de les garder (chiffrés) ; la liste des carnets apparaît, la première lecture démarre dans la minute (le worker doit tourner). Un carnet de 1 000 fiches se lit en une ou deux minutes.

## 3. Régler les carnets

Dans **Carnets d'adresses** :

- **Synchronisé** : « Non » cache le carnet dans SYLAS (ses personnes sont archivées dans SYLAS, rien n'est supprimé chez Apple).
- **Nouvelles fiches** : le carnet où vont les personnes créées dans SYLAS (« Card » chez iCloud).

## 4. Vérifier

- **Contacts** : les personnes de l'iPhone apparaissent, avec leurs organisations (**Contacts › Organisations**).
- Créer une personne dans SYLAS (case « Créer aussi la fiche dans les contacts iCloud » cochée) → elle apparaît sur l'iPhone dans la minute.
- Changer un numéro sur l'iPhone → le changement revient dans SYLAS en 15 minutes au plus (ou **Connecteurs › Synchroniser maintenant**).
- Une personne « importante » avec un rythme de relance : la vue **À relancer** la montre quand le délai est dépassé.
- **Réglages › Contacts › Envois vers iCloud** : rien en échec.

## En cas de problème

| Symptôme                                            | Cause probable et remède                                                                                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connecteur « À réautoriser »                        | Mot de passe d'application révoqué ou mot de passe Apple changé (Apple révoque alors tous les mots de passe d'application) : en créer un nouveau, refaire l'étape 2. |
| Notification « Contacts : changement non appliqué » | La même fiche a été modifiée sur l'iPhone avant l'envoi : la version d'iCloud est gardée. Refaire la modification si elle compte encore.                             |
| Envoi « en échec » après 10 essais                  | iCloud injoignable pendant des heures : vérifier l'état d'iCloud, puis **Réessayer** dans Réglages › Contacts.                                                       |
| « Ce carnet est en lecture seule »                  | Carnet partagé ou d'un autre service : modifier la fiche sur l'iPhone, ou choisir un autre carnet pour les nouvelles fiches.                                         |
| La photo, l'adresse postale ne s'affichent pas      | Voulu : SYLAS ne montre que nom, organisation, fonction, adresses mail, téléphones, anniversaire et note ; le reste de la fiche reste intact dans iCloud.            |
| Un groupe iCloud n'apparaît pas                     | Voulu : les groupes ne sont pas des personnes ; utiliser les étiquettes du CRM.                                                                                      |
