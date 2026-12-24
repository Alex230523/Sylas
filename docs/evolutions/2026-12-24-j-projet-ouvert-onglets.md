# 2026-12-24 — J — Projet ouvert : onglets, dernière visite, santé technique, feuille de route, versements par mois

Fonctions nouvelles des maquettes, validées par Alex le 24 décembre (page « À valider » du canevas, planches
« Projet ouvert », numéros 1 à 4, et « feuille de route »).

## Ce qui change pour Alex

- **Onglets** sous l'en-tête du projet : Vue d'ensemble, Tâches, Mails, Documents, Notes, Finances. « Vue
  d'ensemble » montre tout, comme avant ; les autres ne gardent qu'un sujet. Changer d'onglet ne recharge rien
  (la fenêtre ouverte depuis Aujourd'hui ne se referme pas). Un onglet sans objet n'apparaît pas : « Finances »
  seulement si le projet a des défraiements, des financements ou des versements ; Mails, Documents et Notes
  seulement si leur module est allumé.
- **Mails** et **Documents** : les huit derniers rangés dans le projet, avec un lien vers la liste complète.
- **Depuis ta dernière visite**, en tête de la page : mails arrivés, tâches ajoutées ou faites, chiffres qui ont
  bougé. C'était seulement sur la carte du projet.
- **Santé technique** : la lecture du méga hub (à jour, en retard, en panne), la dernière version et le dernier
  commit lus sur GitHub, les échecs des vérifications sur sept jours. Le bloc n'apparaît que si le projet a une
  application branchée ou un dépôt suivi.
- **Feuille de route** : lue dans une note du projet intitulée « Feuille de route », avec trois titres (« En
  cours », « Livré », « Idées ») et une liste sous chacun. Une case cochée sous « En cours » compte comme livrée.
  Sans cette note, le bloc explique comment la créer.
- **Versements, mois par mois** (onglet Finances et vue d'ensemble) : le brut noté à la main, sur douze mois.

## Choix (Alex n'avait pas tranché : j'ai pris la voie qui ne touche à rien d'autre)

- **Santé technique sans disponibilité ni sauvegarde.** La maquette les montrait, mais aucune application ne les
  envoie à SYLAS. Les afficher demande d'ajouter ces mesures au contrat du méga hub et de modifier Prêt et
  Parasport Manager : à décider à part. Le bloc le dit en une ligne.
- **Feuille de route dans une note**, pas dans une nouvelle table : pas de migration, et elle s'édite avec
  l'éditeur de notes. (Proposé d'abord avec des marques `[x]`, remplacé par des titres : l'éditeur de notes a
  des titres et des listes, c'est plus naturel.)
- **Des barres, pas une courbe**, pour les versements : ce sont des totaux par mois, souvent nuls.
- « Depuis ta dernière visite » est lu avant que la visite en cours soit notée ; après une action dans la page
  (qui la rafraîchit), le bloc peut passer à « Rien de neuf ».
- Les titres des documents de santé restent masqués dans l'onglet Documents (pas de trousseau ici).

## Technique

- `src/domains/business/project-overview.ts` (pur) : `parseRoadmap`, `monthlyTotals`, `techHealth`.
- `src/server/project-window.ts` : `sinceVisit`, `tech`, `roadmap`, `payoutMonths`, `mails`, `documents`.
- `src/components/business/project-extras.tsx` (blocs), `project-window.tsx` (onglets, `data-tabs`),
  `src/components/switcher.tsx` (`TabSwitcher`, `TabButtons`).
- `src/app/globals.css` : `.tabbed`, `.pw-tab`, `.tab-buttons`, `.pw-since-list`, `.pw-tech`, `.pw-roadmap`.
- Aucune migration, aucune dépendance.

## Tests

- Unitaires : `tests/unit/project-overview.test.ts`.
- Bout en bout : `tests/e2e/projet-onglets.spec.ts` (projet `projet-onglets`) : vue d'ensemble, chaque onglet,
  Finances avec un versement, téléphone, accessibilité.

## Reste

- Disponibilité sur 30 jours et sauvegarde (contrat du méga hub).
- Les onglets ne sont pas dans l'adresse : un lien ouvre toujours « Vue d'ensemble ».
