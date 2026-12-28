# Audit du 27/12 : pages d'erreur, heures de Bruxelles, « aujourd'hui » en paramètre

- **Date** : 27 décembre 2026
- **Branche** : `claude/audit-erreurs-heures`, partie de `main` (`c8272757`).
- **Demande d'Alex** : corriger ce que l'audit du 27/12 a trouvé. Ici les constats B1, B2 et B3 (bugs).

## Ce qui change

### Une page qui échoue (B1)

- Avant : une erreur du serveur affichait l'écran par défaut de Next.js, en anglais, sans menu ni bouton.
- Maintenant : « Cette page n'a pas pu s'afficher », avec **Réessayer**, **Retour à Aujourd'hui** et la **référence** de l'erreur, la même que dans le journal du serveur (`docker compose logs web`). Le menu reste.
- Le texte de l'erreur ne s'affiche jamais.
- Après une mise à jour de SYLAS, l'écran recharge la page tout seul, une fois, comme le faisait déjà la fenêtre d'erreur.
- Fichiers : `src/components/shell/error-screen.tsx`, `src/app/error.tsx`, `src/app/(owner)/error.tsx`, `src/app/(proches)/error.tsx`, `src/app/global-error.tsx` (dernier filet, avec ses propres styles), `src/components/shell/auto-reload.ts`.

### Heures de l'appareil (B2)

Ces écrans prenaient le fuseau de l'appareil. À Bruxelles rien ne change ; ailleurs, ils affichaient ou enregistraient une autre heure que le reste de SYLAS.

| Écran                                                              | Avant                                              | Maintenant                 |
| ------------------------------------------------------------------ | -------------------------------------------------- | -------------------------- |
| « Je l'ai croisé » (contact)                                       | heure saisie et affichée au fuseau de l'appareil   | heure de Bruxelles         |
| Échange noté sur une fiche                                         | heure saisie au fuseau de l'appareil               | heure de Bruxelles         |
| Ajouter un message depuis le Mac ou l'iPhone                       | idem                                               | heure de Bruxelles         |
| « Tu as déjà… » (tâche, rendez-vous, suggestion de la semaine)     | créneau vérifié et affiché au fuseau de l'appareil | heure de Bruxelles         |
| Formulaire d'un rendez-vous                                        | chevauchement cherché au fuseau de l'appareil      | heure de Bruxelles         |
| Note : « Enregistré à… »                                           | heure de l'appareil                                | heure de Bruxelles         |
| Hors ligne : agenda, échéances, dernière synchro, rendez-vous créé | jour et heure de l'appareil                        | jour et heure de Bruxelles |
| Plan du homestead : mois en cours d'une plante                     | mois de l'appareil                                 | mois de Bruxelles          |

`src/components/format.ts` gagne `formatDayTime`, `formatLongDateTime`, `formatShortDay`, `toDateTimeInput` et `fromDateTimeInput`.

### « Aujourd'hui » lu à l'horloge de la base (B3)

Quatre requêtes utilisaient `current_date`. La base de production est réglée sur Bruxelles, donc rien n'était faux chez Alex ; sur une base en UTC (CI, autre hébergement), le jour était celui de la veille entre minuit et une ou deux heures. Elles reçoivent maintenant le jour de Bruxelles en paramètre :

- opérations bancaires proposées pour une personne (`crm/person-operations.ts`) ;
- poids d'un expéditeur par son rôle en cours (`mail/sender-weight.ts`) ;
- projet proposé pour une conversation (`messages/project-suggest.ts`) ;
- tâches retirées d'une période de flow modifiée (`calendar/flow.ts`).

## Garde-fous

`tests/unit/format-fuseau.test.ts` échoue si un écran formate une date sans nommer son fuseau, lit l'heure locale de l'appareil, interprète une heure sans fuseau, ou si une requête reprend `current_date`. Les fonctions sont éprouvées sur un appareil réglé sur Tokyo, New York, UTC et Bruxelles.

## Vérifié

- `npm run check`, `npm run test:integration`, chaîne de bout en bout complète en UTC (voir la pull request pour les chiffres).
- Parcours `erreurs` : une table est renommée le temps d'un chargement ; l'écran d'erreur apparaît, sans nom de table ; « Réessayer » réaffiche la page. Regardé en 1 440 px et en 390 px.

## Non vérifié

- `global-error.tsx` (erreur dans la mise en page racine) : aucun moyen simple de la provoquer dans un test ; relu, typé, non vu à l'écran.
- Un vrai appareil réglé sur un autre fuseau.
