# Veille légale : les repères de SYLAS qui viennent de la loi

Décision d'Alex (1er janvier 2027) : « pour tous les points qui sont légaux, je veux un check tout le temps en janvier, et une notif : soit une proposition de modification, soit "c'est ok, rien ne change" ». Détail et raisons : [ADR 0084](decisions/0084-veille-legale-de-janvier.md).

## Comment ça marche

- **Qui** : une tâche planifiée de Claude (hors de SYLAS, elle ne coûte rien au budget de 10 € par mois), les **5 et 25 janvier** de chaque année. Le second passage sert aux montants publiés tard.
- **Ce qu'elle fait** : pour chaque ligne du registre ci-dessous, elle cherche la valeur de l'année sur la source officielle et la compare à ce que SYLAS porte.
- **Ce qu'Alex reçoit** : une tâche dans SYLAS « Veille légale de janvier AAAA », qui range chaque repère dans « à valider », « pas encore publié », « rien ne change » ou « non vérifié », et une notification de Claude sur son téléphone.
- **Ce qui change dans SYLAS** : rien sans Alex. Un repère gardé en base devient une **proposition « À valider »** (action de la couche d'actions, « sur validation »). Un repère écrit dans le code devient une **pull request**.
- **Si le Mac est éteint** ce jour-là : la tâche est liée au Mac (c'est par lui qu'elle écrit dans SYLAS). Elle peut attendre son retour ou ne pas tourner ; la page de la tâche, dans Claude, liste chaque passage. Sans tâche « Veille légale de janvier AAAA » dans SYLAS fin janvier, la relancer à la main.

Ce sont des repères à vérifier avec un comptable ou un juriste, pas un conseil. Une valeur introuvable sur une source officielle n'est ni devinée ni calculée : elle est dite « pas encore publiée ».

## Le registre

| Repère                                                                               | Où il vit                                                                                  | Comment il change                                   | Source officielle à relire                                                                                                    |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Défraiement des volontaires : plafond par jour et par an (ordinaire)                 | table `allowance_caps`, régime `volunteer`                                                 | proposition `business.allowance_cap.save`           | Conseil supérieur des volontaires (SPF Sécurité sociale) ; INAMI, « indemnité maximale autorisée pour un travail volontaire » |
| Défraiement des volontaires : plafond annuel majoré (sport : entraîneurs, arbitres…) | `allowance_caps`, régime `volunteer_coach`                                                 | proposition `business.allowance_cap.save`           | Conseil supérieur des volontaires ; SPF Finances, page « Bénévoles »                                                          |
| Maximum annuel du travailleur social                                                 | `allowance_caps`, régime `social_worker`                                                   | proposition `business.allowance_cap.save`           | montant donné par Alex en 2026 : lui redemander sa source                                                                     |
| Droits d'auteur : plafond annuel, précompte, part maximale                           | code, `src/domains/business/tax-notes.ts` (`TAX_PARAMS`), puis validation d'Alex par année | pull request, puis « Valider » dans la fenêtre Prêt | SPF Finances, avis d'indexation des montants (art. 17 CIR 92)                                                                 |
| Dividendes : précompte ordinaire, première tranche exonérée, VVPR-bis                | code, `tax-notes.ts`                                                                       | pull request, puis validation                       | SPF Finances, « exonération des dividendes » ; Moniteur belge pour un changement de taux                                      |
| Bail d'habitation : enregistrement et indexation du loyer (Bruxelles, Wallonie)      | code, `src/domains/finances/property-region.ts` (`RULES_CHECKED_ON`, `SOURCES`)            | pull request                                        | be.brussels et wallonie.be (pages citées dans le fichier) ; Statbel pour l'indice santé                                       |
| Garantie légale de deux ans sur un achat                                             | code, `src/domains/inventory/receipt.ts` et `amazon.ts`                                    | pull request                                        | SPF Économie, garantie légale                                                                                                 |
| Courses lues chez Strava : affichage limité à 7 jours                                | code, `src/domains/sport/strava.ts`                                                        | pull request                                        | conditions de l'API de Strava (une règle de contrat, pas une loi : relue avec le reste)                                       |

Les échéances récurrentes (`src/domains/tasks/deadlines.ts`) ne sont pas dans le registre : SYLAS n'invente aucune date légale, c'est Alex qui saisit la première.

## Ajouter un repère

Toute valeur ou règle qui vient d'une loi, d'un arrêté, d'une circulaire ou d'un contrat (plafond, taux, délai, seuil) s'ajoute à ce registre **dans la même pull request** que le code qui la porte, avec sa source officielle et la date du relevé.

## Relevés

| Date             | Résultat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1er janvier 2027 | Plafond ordinaire des volontaires 2027 proposé (45,80 € par jour, 1 832,02 € par an, source INAMI). Plafond majoré du sport 2027 et repères fiscaux des revenus 2027 : pas encore publiés. Revenus 2026 (droits d'auteur 77 220 €, dividendes 833 €, précompte 30 %) et indexation des loyers à Bruxelles : rien ne change ; un gel de l'indexation pour les PEB F et G est annoncé à Bruxelles pour 2028. Non vérifié : travailleur social, garantie légale, règles wallonnes, Strava. |
