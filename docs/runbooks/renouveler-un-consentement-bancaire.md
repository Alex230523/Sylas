# Renouveler un accès bancaire (Enable Banking)

Quand : SYLAS a créé la tâche « Renouveler l'accès bancaire : … » (14 jours avant la fin) ou « Relier à nouveau le compte : … » (Actual dit que la banque demande un nouveau consentement), ou Finances montre « Synchro bancaire en échec ». Contexte : [ADR 0026](../decisions/0026-finances-actual-budget.md), [installer Actual Budget](installer-actual-budget.md).

Une banque européenne ne donne accès aux comptes que pour **90 jours au plus** (règles PSD2) ; certaines moins. Ni Actual ni SYLAS ne peuvent prolonger cet accès : il faut le redonner, depuis la banque. Cinq minutes par compte.

## 1. Redonner l'accès dans Actual

1. Ouvrir `https://<SYLAS_DOMAIN>:8020` **dans un navigateur** (pas l'application de bureau d'Actual), puis le budget et le compte concernés.
2. Le compte affiche « This account is experiencing connection problems. Let's fix it. » : cliquer dessus → **Reauthorize**. (Avant l'expiration, le message n'apparaît pas toujours : passer alors par le menu du compte pour le relier à nouveau à Enable Banking, en gardant le compte Actual existant.)
3. Choisir le pays et la banque → **Link bank in browser** → valider auprès de la banque (itsme, lecteur de carte…).
4. Dans la fenêtre **Link Accounts** : pour chaque compte bancaire, **Set up bank sync**, puis choisir le **compte Actual existant** (« Account in Actual ») — surtout pas un nouveau compte — et **Link accounts**.
5. Vérifier que chaque compte d'Actual correspond au bon compte bancaire. Les transactions déjà là restent.

## 2. Noter la nouvelle date dans SYLAS

1. SYLAS → **Réglages › Finances › Accès bancaires**.
2. Pour chaque compte relié à nouveau : « Accès donné le » = aujourd'hui, durée = 90 jours (ou ce que la banque a affiché) → **Noter**.
3. La fin affichée se met à jour, ici et dans le centre des connecteurs. La tâche « Renouveler… » peut être cochée.

## 3. Vérifier

- La synchro bancaire suivante (8 heures au plus, ou « Synchroniser maintenant » dans le centre des connecteurs pour relire Actual) apporte les transactions des jours manqués : la banque les rend sur plusieurs semaines.
- Finances ne montre plus d'alerte pour ce budget.

## En cas de problème

| Symptôme                                             | Cause probable et remède                                                                                                                                                                                                          |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| La banque n'apparaît pas dans la liste               | Le compte bancaire n'est plus relié dans le panneau d'Enable Banking (mode restreint) : l'y relier d'abord ([installer Actual Budget](installer-actual-budget.md), étape 3).                                                      |
| « redirect » ou adresse de retour refusée            | L'adresse de retour de l'application Enable Banking doit être exactement `https://<SYLAS_DOMAIN>:8020/enablebanking/auth_callback` (à corriger après un changement de nom Tailscale).                                             |
| Un nouveau compte en double est apparu dans Actual   | À l'étape 1.4, un nouveau compte a été créé au lieu de choisir l'existant : recommencer l'étape 1 en choisissant le compte existant, puis, dans Actual, déplacer vers lui les transactions du doublon avant de fermer ce dernier. |
| « trop de demandes » après le renouvellement         | La banque limite à quatre accès par jour : attendre le lendemain, ne pas relancer la synchro bancaire à la main.                                                                                                                  |
| La tâche revient pour un compte qui n'est plus relié | Le compte est encore marqué relié dans Actual : retirer sa synchro bancaire dans Actual, ou le fermer.                                                                                                                            |
