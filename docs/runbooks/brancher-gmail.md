# Brancher Gmail et le Google Workspace de Prêt

Quand : à l'installation du lot 2 (Gmail du club, Workspace de Prêt), quand une boîte affiche « À réautoriser », ou pour ajouter une boîte Google. Décision : [ADR 0018](../decisions/0018-mails.md).

Il faut **une** application OAuth chez Google, qui sert à toutes les boîtes Google (le Gmail du club et le Workspace de Prêt). Compter 20 minutes la première fois.

## 1. Créer l'application chez Google

Sur [console.cloud.google.com](https://console.cloud.google.com), avec le compte Google d'Alex :

1. **Nouveau projet** : `SYLAS`.
2. **API et services › Bibliothèque** : chercher **Gmail API** → **Activer**.
3. **Google Auth Platform** (ou « Écran de consentement OAuth ») :
   - **Branding** : nom de l'application `SYLAS`, adresse d'assistance et de contact : celle d'Alex. Pas de logo (sinon Google exige une vérification).
   - **Audience** : type **Externe** (une seule application pour le Gmail personnel du club et le Workspace de Prêt). Ajouter les deux adresses comme **utilisateurs de test** pour le premier essai.
   - **Accès aux données** : ajouter la portée `https://www.googleapis.com/auth/gmail.modify` (lire, ranger, envoyer ; jamais supprimer définitivement) et, depuis le lot 9, `https://www.googleapis.com/auth/gmail.settings.basic` (la réponse automatique des voyages, rien d'autre). Une boîte branchée avant le lot 9 se reconnecte une fois pour l'accorder.
4. **Clients** → **Créer un client** : type **Application Web**, nom `SYLAS NAS`, **URI de redirection autorisé** : l'adresse affichée dans SYLAS › Réglages › Mails, panneau « Application Google » (`https://sylas.<tailnet>.ts.net/api/mail/oauth/retour`).
5. Copier l'**ID client** et le **code secret du client** dans Bitwarden (élément « SYLAS — Google OAuth »).
6. **Audience** → **Publier l'application** (passer « En production »). Sans cette étape, Google coupe l'accès au bout de **7 jours**. Google affichera ensuite un avertissement « application non validée » à la connexion : c'est normal pour une application personnelle (moins de 100 utilisateurs) ; aucune vérification n'est nécessaire.

## 2. La donner à SYLAS

1. SYLAS → **Réglages › Mails** → panneau **Application Google (Gmail, Workspace)** (connexion récente demandée : se reconnecter si besoin).
2. **Identifiant client** et **Secret client** → **Enregistrer Google (Gmail, Workspace)**. Le secret est chiffré ; il ne sera plus affiché.

## 3. Autoriser l'application dans le Workspace de Prêt (administrateur)

Un Workspace bloque par défaut une application externe non validée qui lit les mails. Dans la [console d'administration Google](https://admin.google.com) de Prêt :

1. **Sécurité › Accès et contrôle des données › Commandes des API**.
2. **Gérer l'accès des applications tierces** → **Configurer une nouvelle application** → rechercher par **ID client** (celui de l'étape 1).
3. Choisir l'application `SYLAS` → portée : le compte d'Alex (ou toute l'organisation) → accès : **Approuvée** (« Trusted »).

## 4. Brancher chaque boîte

Dans Réglages › Mails, panneau **Brancher une boîte** :

1. Fournisseur **Google**, nom `Gmail du club`, contexte par défaut **Tigerstorm** → **Brancher (ouvre la page du fournisseur)**.
2. Chez Google : choisir le compte, passer l'avertissement « application non validée » (**Paramètres avancés › Accéder à SYLAS**), cocher l'accès à Gmail → **Continuer**.
3. Retour dans SYLAS : « Boîte branchée ». La première lecture commence dans la minute : l'archive (24 derniers mois par défaut) arrive par tranches, les mails des 7 derniers jours passent par le tri de l'IA.
4. Recommencer avec le compte du Workspace : nom `Workspace de Prêt`, contexte **Prêt**.

Sur la carte de chaque boîte : nom, contexte par défaut, profondeur de l'archive (mois, vide = tout l'historique), tri par l'IA des nouveaux mails.

## 5. Vérifier

- **Mails** : les mails récents apparaissent, triés (type, urgence, résumé) dans les minutes qui suivent ; ceux qui demandent une action sont dans « À traiter ».
- **Connecteurs** : la boîte est « OK ».
- Répondre à un mail de test depuis SYLAS (« Envoyer ») : la réponse part dans la minute et apparaît dans « Envoyés » chez Google.

## En cas de problème

| Symptôme                                                    | Cause probable et remède                                                                                                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google affiche `redirect_uri_mismatch`                      | L'URI de redirection du client Google ne correspond pas exactement à celle affichée dans Réglages › Mails (https, nom Tailscale, pas de barre finale).     |
| « Accès bloqué » ou `admin_policy_enforced` (Prêt)          | L'application n'est pas approuvée dans la console d'administration du Workspace : étape 3.                                                                 |
| Boîte « À réautoriser » au bout d'une semaine               | L'application est restée « en test » : la publier (étape 1.6), puis **Réautoriser** sur la carte de la boîte.                                              |
| Boîte « À réautoriser » après un changement de mot de passe | Google révoque les jetons quand le mot de passe change : **Réautoriser**.                                                                                  |
| « Ce compte est relié à une autre adresse »                 | Le compte choisi chez Google n'est pas celui de la boîte à réautoriser : recommencer en choisissant le bon compte.                                         |
| « Accès refusé chez le fournisseur »                        | « Annuler » a été cliqué chez Google, ou la case d'accès à Gmail n'a pas été cochée : recommencer.                                                         |
| Mails « tri en attente » qui ne bougent pas                 | Pas de clé Claude ou plafond du mois atteint (Réglages › IA), ou worker arrêté (Réglages › Système). Voir [clé Claude et budget](cle-claude-et-budget.md). |

Si « Brancher » ne part pas chez le fournisseur : au bout de quelques secondes, un bouton « Ouvrir la page de … » apparaît sous le formulaire ; sinon, le message rouge dit pourquoi (session de plus de 30 minutes, application incomplète, SYLAS injoignable). Réenregistrer l'application sans ressaisir le secret garde celui qui est enregistré.

Retirer l'accès : **Débrancher** dans Réglages › Mails (les mails importés restent), et/ou [myaccount.google.com › Sécurité › Applications tierces](https://myaccount.google.com/connections).

### Si « Brancher » échoue (plan unique 06)

Chaque échec dit quoi faire, le bouton redevient cliquable et ce qui était saisi reste :

- **« reconfirme ton identité »** (connexion de plus de 30 minutes, avant ou au retour de Google) : cliquer « Reconfirmer mon identité » (Face ID), puis rebrancher. La protection des 30 minutes ne change pas.
- **« SYLAS ne répond pas »** : vérifier Tailscale, puis réessayer.
- **« HTTP 502 »**, **« Réponse inattendue »** ou **« n'a pas rendu l'adresse »** : recharger la page, puis rebrancher.
- **« pas la page de Google »** : SYLAS a refusé de quitter la page vers une autre adresse ; recharger, puis rebrancher. Si cela se répète, ne pas insister et le signaler.
