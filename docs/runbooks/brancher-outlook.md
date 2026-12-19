# Brancher Outlook (compte Microsoft personnel)

Quand : à l'installation du lot 2 (Outlook perso), quand la boîte affiche « À réautoriser », ou avant l'expiration du secret de l'application (SYLAS prévient 30 jours avant). Décision : [ADR 0018](../decisions/0018-mails.md).

Il faut **une** application enregistrée chez Microsoft (Microsoft Entra). SYLAS se connecte aux comptes **personnels** (Outlook.com, Hotmail, Live) ; un compte professionnel Microsoft 365 demanderait une autre configuration.

## 1. Enregistrer l'application chez Microsoft

Sur [entra.microsoft.com](https://entra.microsoft.com) (ou le portail Azure), avec le compte Microsoft d'Alex. Microsoft demande un annuaire (« tenant ») : un compte Azure gratuit en crée un.

1. **Applications › Inscriptions d'applications › Nouvelle inscription**.
2. Nom : `SYLAS`. Types de comptes pris en charge : **Comptes Microsoft personnels uniquement**.
3. URI de redirection : plateforme **Web**, adresse affichée dans SYLAS › Réglages › Mails, panneau « Application Microsoft » (`https://sylas.<tailnet>.ts.net/api/mail/oauth/retour`) → **S'inscrire**.
4. Copier l'**ID d'application (client)** dans Bitwarden (élément « SYLAS — Microsoft OAuth »).
5. **Certificats et secrets › Nouveau secret client** : description `SYLAS NAS`, expiration **24 mois** (le maximum). Copier tout de suite la **Valeur** (pas l'« ID de secret ») dans Bitwarden, avec sa date de fin : Microsoft ne la remontre plus.
6. **API autorisées › Ajouter une autorisation › Microsoft Graph › Autorisations déléguées** : `offline_access`, `User.Read`, `Mail.ReadWrite`, `Mail.Send` et, depuis le lot 9, `MailboxSettings.ReadWrite` (la réponse automatique des voyages). Une boîte branchée avant le lot 9 se reconnecte une fois pour l'accorder ; sans cela, elle continue de marcher, sans réponse automatique. (Le consentement est donné par Alex à la connexion.)

## 2. La donner à SYLAS

1. SYLAS → **Réglages › Mails** → panneau **Application Microsoft (Outlook.com)** (connexion récente demandée).
2. **Identifiant client**, **Secret client** et **Fin de validité du secret** (la date notée à l'étape 1.5) → **Enregistrer Microsoft (Outlook.com)**.

La règle « Secrets qui expirent » (Automatisations) préviendra 30 jours avant la fin du secret.

## 3. Brancher la boîte

Réglages › Mails, panneau **Brancher une boîte** :

1. Fournisseur **Microsoft**, nom `Outlook perso`, contexte par défaut **Perso** → **Brancher (ouvre la page du fournisseur)**.
2. Chez Microsoft : choisir le compte, accepter les autorisations demandées.
3. Retour dans SYLAS : « Boîte branchée ». L'archive arrive par tranches ; les mails des 7 derniers jours passent par le tri.

## 4. Vérifier

- **Mails** : les mails d'Outlook apparaissent, triés, avec le compte « Outlook perso ».
- **Connecteurs** : la boîte est « OK ».
- Une réponse envoyée depuis SYLAS apparaît dans « Éléments envoyés » d'Outlook.

## Renouveler le secret (tous les 24 mois au plus)

1. Entra → l'application `SYLAS` → **Certificats et secrets › Nouveau secret client** (24 mois) ; copier la **Valeur**.
2. SYLAS → Réglages › Mails → application Microsoft : coller le nouveau secret et sa date de fin → **Enregistrer**.
3. Vérifier qu'Outlook se synchronise encore (Connecteurs), puis supprimer l'ancien secret chez Microsoft.

## En cas de problème

| Symptôme                                               | Cause probable et remède                                                                                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Microsoft : `AADSTS50011` (adresse de réponse)         | L'URI de redirection de l'application ne correspond pas exactement à celle affichée dans Réglages › Mails.                                  |
| Microsoft : `AADSTS7000215` (secret client non valide) | La **Valeur** du secret n'a pas été copiée (c'est l'« ID de secret ») ou le secret a expiré : en créer un nouveau (section « Renouveler »). |
| Microsoft : compte refusé                              | L'application accepte les comptes **personnels uniquement** : un compte professionnel n'est pas pris en charge.                             |
| Boîte « À réautoriser »                                | Mot de passe changé, consentement retiré, ou secret expiré : régler la cause puis **Réautoriser** sur la carte de la boîte.                 |
| Mails « tri en attente » qui ne bougent pas            | Pas de clé Claude, plafond atteint ou worker arrêté : voir [clé Claude et budget](cle-claude-et-budget.md).                                 |

Si « Brancher » ne part pas chez le fournisseur : au bout de quelques secondes, un bouton « Ouvrir la page de … » apparaît sous le formulaire ; sinon, le message rouge dit pourquoi (session de plus de 30 minutes, application incomplète, SYLAS injoignable). Réenregistrer l'application sans ressaisir le secret garde celui qui est enregistré.

Retirer l'accès : **Débrancher** dans Réglages › Mails, et/ou [account.live.com/consent/Manage](https://account.live.com/consent/Manage).

### Si « Brancher » échoue (plan unique 06)

Chaque échec dit quoi faire, le bouton redevient cliquable et ce qui était saisi reste :

- **« reconfirme ton identité »** (connexion de plus de 30 minutes, avant ou au retour de Microsoft) : cliquer « Reconfirmer mon identité » (Face ID), puis rebrancher. La protection des 30 minutes ne change pas.
- **« SYLAS ne répond pas »** : vérifier Tailscale, puis réessayer.
- **« HTTP 502 »**, **« Réponse inattendue »** ou **« n'a pas rendu l'adresse »** : recharger la page, puis rebrancher.
- **« pas la page de Microsoft »** : SYLAS a refusé de quitter la page vers une autre adresse ; recharger, puis rebrancher. Si cela se répète, ne pas insister et le signaler.

## Si Microsoft confirme le consentement mais que la boîte reste absente

La redirection se fait dans le même onglet. Le courriel de Microsoft ne confirme que l’autorisation. Lire l’étape affichée en haut de Réglages › Mails.

- **Application** — vérifier la configuration enregistrée.
- **Autorisation** — si Microsoft refuse le client, vérifier la valeur du secret, sa validité et le client correspondant. Si le code est refusé, recommencer dans un seul onglet avec une nouvelle demande.
- **Profil** — vérifier le compte personnel sélectionné et la permission déléguée User.Read si l’accès est refusé.
- **Enregistrement** — vérifier le stockage de SYLAS et la liste des boîtes avant de réessayer.

Ne jamais transmettre l’adresse complète du retour, les jetons ou le secret. Pour confirmer la réussite, vérifier la présence de la boîte puis la date de première lecture.
