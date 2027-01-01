# Réglages, étape 4 (fin) : les pages courtes en quatre étages

Date : 01/01/2027. Branche : `claude/reglages-pages-courtes-etages`. Contient déjà la PR #401 (Système et Mails).

## Ce qui change

Dix-neuf pages de réglage rangent leurs blocs dans le même ordre que Messages, Système et Mails : État, Branchements, Comportement, Avancé. Aucun bloc n'est retiré, aucune ancre ne change, aucune migration.

| Page                    | 1 · État                           | 2 · Branchements                                              | 3 · Comportement                                      | 4 · Avancé (replié)                                               |
| ----------------------- | ---------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------- |
| Agenda                  | Envois vers les agendas            | Apple Calendar, Google Agenda, Parasport Manager, Calendriers |                                                       |                                                                   |
| Agents                  | Arrêt général                      | Agents, Brancher Claude sur le Mac                            |                                                       |                                                                   |
| Budget                  | Ce mois-ci, IA par usage           |                                                               | Plafonds, Coûts fixes                                 | Prix des modèles                                                  |
| Contacts                | Envois vers iCloud                 | Contacts iCloud, Carnets d'adresses, LinkedIn                 |                                                       |                                                                   |
| Documents               | Coffre chiffré                     | Paperless-ngx, Raccourci « Range ce ticket »                  | Lecture par Claude                                    |                                                                   |
| Finances                |                                    | Actual Budget, Mot de passe, Budgets suivis, Accès bancaires  | Classement par Claude                                 |                                                                   |
| Fond de carte           | Ce que SYLAS trouve                | Le dossier, Les polices et les icônes, Le fond de carte       |                                                       |                                                                   |
| Applications            | Applications branchées             | Brancher une application, GitHub                              |                                                       |                                                                   |
| IA                      | Plafond du mois, Dépense par usage | Clé Claude, Fournisseurs                                      | Modèle de chaque usage, Météo du briefing             | Derniers appels                                                   |
| Exports de tes services |                                    | Netflix, Amazon, Uber et Bolt                                 | Commandes Amazon à trier (s'il y en a)                |                                                                   |
| Maison                  |                                    | Home Assistant                                                | Soirée et absence                                     |                                                                   |
| Notes                   | Recherche par le sens              | Mémo vocal                                                    |                                                       |                                                                   |
| Notifications           |                                    | Cet appareil, Appareils abonnés                               |                                                       |                                                                   |
| Photos et carte         |                                    | Immich, Carte hors ligne                                      |                                                       |                                                                   |
| Proches                 |                                    | Proches                                                       | Calendrier commun, Profils Streameo, Voyages partagés |                                                                   |
| Raccourcis iOS          |                                    | Jetons de capture, Créer le Raccourci                         |                                                       | « Dis Siri, SYLAS », Homestead, Pin Traveler, « Range ce ticket » |
| Sport                   |                                    | Apple Santé, Arrivée à la salle, Strava, Garmin               |                                                       |                                                                   |
| Streameo                |                                    | Adresse, Contrat                                              |                                                       |                                                                   |
| Tâches                  |                                    |                                                               | Catégories, Modèles, Échéances récurrentes            |                                                                   |

Cinq pages d'un seul bloc restent telles quelles : Apparence, Contextes, Journaux, Modules, Sécurité.

## Ce qui est replié

- Budget : « Prix des modèles ».
- IA : « Derniers appels ».
- Raccourcis iOS : le mode d'emploi de chaque raccourci. Un lien qui le vise (`/reglages/raccourcis#range-ce-ticket`, depuis Documents) le déplie.

## Vérifié

- `npm run check`.
- Bout en bout : `reglages-accueil` (les dix-neuf pages, aucun étage vide, Raccourcis et Budget de près).
- Un test unitaire refuse une page de réglage sans étages hors de la liste des cinq.

## Reste

- Règle 8 : modifier par un bouton qui ouvre une fenêtre. Les formulaires sont encore étalés.
- Étape 5 : réglages dans ⌘K, bouton « Régler » dans chaque module.
- Rien n'a été vu avec les données réelles d'Alex.
