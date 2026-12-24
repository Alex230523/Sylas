# 2026-12-24 — G — Agenda : vues Jour, 7 jours, Mois et filtre par calendrier

Fonctions nouvelles des maquettes, validées par Alex le 24 décembre (page « À valider » du canevas, planche Agenda,
numéros 1 et 2).

## Ce qui change pour Alex

- **Trois vues**, à côté de « Nouvel événement » : **Jour** (une seule colonne, large), **7 jours** (la semaine,
  comme avant) et **Mois** (une case par jour). La vue en cours est en bleu plein. Les boutons d'à côté avancent
  et reculent d'un jour, d'une semaine ou d'un mois selon la vue.
- **Mois** : chaque case montre les jours fériés et anniversaires, puis les trois premiers rendez-vous ; « + 2
  autres » et le numéro du jour ouvrent la vue Jour. Sur téléphone, la case montre le jour et le nombre de
  rendez-vous. Le mois se lit, il ne se modifie pas : on trace et on déplace dans Jour et 7 jours.
- **Filtre par calendrier** : une pastille par calendrier synchronisé, à la couleur de sa casquette. Un clic le
  masque (pastille barrée), un autre le réaffiche ; « Tout afficher » remet tout. Rien n'est modifié dans Apple
  Calendar ni dans les réglages.

## Choix

- La vue, le jour et les calendriers masqués sont **dans l'adresse** (`?vue=`, `?jour=`, `?sans=`) : un favori,
  un retour arrière ou un lien rouvrent la même vue. Le filtre suit quand on change de vue ou de période, mais il
  **n'est pas mémorisé** d'une visite à l'autre : rouvrir « Agenda » depuis le menu montre tout.
- `/agenda` et `/agenda?semaine=AAAA-MM-JJ` ne changent pas : les liens déjà posés dans SYLAS marchent tels quels.
- Un calendrier masqué sort aussi de la liste des chevauchements. Les jours fériés calculés restent dédoublonnés
  avec tous les calendriers, masqués ou non.
- Les périodes de flow ne s'affichent pas en vue Mois (elles se règlent et se remplissent au jour ou à la semaine).
- Pas de script en plus : les vues et le filtre sont des liens.

## Technique

- `src/lib/agenda-view.ts` : `agendaRange`, `agendaHref`, `parseHiddenCalendars`, `toggleHidden`, purs.
- `src/domains/calendar/events.ts` : `OccurrenceView` porte `calendarId`.
- `src/components/calendar/month-grid.tsx` : composant serveur. `week-planner.tsx` : la grille prend le nombre de
  jours reçu (`--week-days`).
- `src/app/(owner)/agenda/page.tsx`, `src/app/globals.css` (`.cal-filters`, `.agenda-views`, `.month*`).
- Aucune migration, aucune dépendance.

## Tests

- Unitaires : `tests/unit/agenda-view.test.ts` (périodes, mois de 4, 5 et 6 semaines, changement d'année, dates
  invalides, filtre, adresses).
- Bout en bout : `tests/e2e/agenda-vues.spec.ts` (projet `agenda-vues`) : masquer et réafficher un calendrier,
  vue Jour, vue Mois sur ordinateur et téléphone, accessibilité (axe) sur chaque vue.

## Reste

- Mémoriser le filtre d'une visite à l'autre, si Alex le veut.
- Glisser un rendez-vous d'un jour à l'autre dans la vue Mois.
