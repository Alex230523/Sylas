# 29 décembre 2026 (e) — Objectif de course relié à l'agenda et aux mails

Demande d'Alex : « Depuis course pouvoir facilement ajouter un objectif, qui serait lié au reste, qui s'afficherait aussi au calendrier et qui aurait les liens de tous les emails liés à cet event », puis « pouvoir changer le temps en par km (sur tout) et pas que en distance totale ». Maquette validée : « À valider · Objectif de course ».

## Ce qui change

- **Sport › Course : bouton « + Objectif ».** Quatre champs : nom, date, distance, objectif (facultatif). L'objectif se donne en **allure par km** (« 5:12 ») ou en **temps total** (« 52:00 ») ; le formulaire dit l'autre (« soit 52 min 00 s sur 10 km »). Une saisie illisible bloque l'envoi et dit comment l'écrire.
- **Allure par km ou temps total, un seul choix pour tout Sport** (`sport_settings.time_display`, l'allure par défaut). Le choix se fait dans Course et vaut pour la liste des objectifs et la fiche. La cible est gardée à la seconde (`targetSeconds`), sinon une allure retomberait sur une minute ronde.
- **Le jour de la course dans l'agenda** : un rendez-vous « journée entière » au nom de la course, relié à l'objectif par le lien universel `planned_in` (objectif → événement). Rien n'est copié.
  - Jour ou nom changé sur l'objectif → le rendez-vous suit.
  - Rendez-vous déplacé dans l'agenda de SYLAS → l'objectif suit tout de suite.
  - Rendez-vous déplacé ailleurs (iPhone, Apple Calendar) → la fiche le dit et propose « Prendre le jour de l'agenda » : un déplacement fait par erreur ne change pas la course en silence.
  - Rendez-vous supprimé → l'objectif reste ; « L'inscrire à l'agenda » le remet. Objectif retiré → son rendez-vous aussi.
  - Sans calendrier modifiable, l'objectif se crée quand même ; la fiche renvoie vers Réglages › Agenda.
- **Mails liés** : la fiche propose les mails dont l'objet cite la course (recherche de texte, ni spam, ni corbeille, ni brouillons ; aucune IA, rien ne sort de SYLAS). « Relier » les attache par un lien `related`, « Détacher » les retire. « Relier un autre mail » cherche d'autres mots de l'objet.

## Actions et routes

- `sport.goal.create` accepte `targetSeconds` et `agenda: false` ; rend `inAgenda`.
- `sport.goal.agenda` (`show`, `hide`, `follow`) — `POST /api/sport/objectifs/:id/agenda`.
- `sport.goal.mail` (`mailId` ou `linkId`) — `POST /api/sport/objectifs/:id/mails`.
- `sport.settings.update` accepte `timeDisplay`.
- Tous en validation pour les agents, comme les autres écritures d'objectif.

Migration `202612291958_sport_objectif_affichage` : colonne `sport_settings.time_display`.

## Limites connues

- Les mails sont proposés à l'ouverture de la fiche ; il n'y a pas encore de notification « un nouveau mail cite ta course ».
- Le choix allure/temps vaut pour les objectifs (liste et fiche). Les sorties affichent déjà leur allure ; les records et les conseils ne lisent pas encore ce réglage.
- Un objectif abandonné garde son rendez-vous (« Retirer de l'agenda » l'enlève).
- La fiche ne crée pas la tâche « retirer le dossard » : les étapes de l'objectif en tiennent lieu.

## Vérifié

- Unitaires : `tests/unit/objectif-course.test.ts`.
- Intégration : `tests/integration/objectif-course.integration.ts` (agenda dans les deux sens, mails, réglage).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, « objectif de course… » (création, fiche, agenda, mails, temps total, axe).
