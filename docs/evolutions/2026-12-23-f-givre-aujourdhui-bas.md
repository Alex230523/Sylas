# 2026-12-23 — F — Style Givre, lot 2B : sport, habitudes, 7 jours, tuiles

Suite du style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)) sur Aujourd'hui, d'après la maquette validée
par Alex (canevas « SYLAS — Aujourd'hui, avant et après »).

## Ce qui change pour Alex

- **Sport, cette semaine** : en tête du bloc « Santé et sport », deux lignes de sept pastilles (Salle, Course), du
  lundi au dimanche. Un V blanc sur vert quand c'est fait, un anneau en pointillé bleu quand la salle est prévue
  (tes jours fixes), en pointillé gris quand elle est manquée, un point pour le repos. À droite, deux chiffres :
  les séances de salle sur ton nombre de jours fixes, et les kilomètres courus. Objectif atteint : contour vert et
  halo, pas de tuile coloriée.
- **Habitudes** : les habitudes simples sont une grille de pastilles, le nom dessous. Une habitude mesurée
  (pages, minutes, dernier écran) garde sa ligne, avec sa jauge et « Noter ».
- **« Les 7 prochains jours »** remplace « La semaine » : le bloc commence aujourd'hui, plus le lundi. La colonne
  d'aujourd'hui est en verre, cernée de bleu, avec son étiquette.
- **Finances et Projets** : des tuiles en verre. La couleur reste dans le chiffre (entrées vertes, sorties ambre)
  et dans le liseré du projet.
- **Hall of Fame** : le premier souvenir est plus large, cerné d'or.

## Ce qui n'est pas dans ce lot

- **Les pas et le poids** de la maquette ne sont pas dans la ligne « Sport, cette semaine » : ce sont des données
  de santé, qui restent dans la zone protégée (reconfirmation), juste dessous.
- **Le poids idéal** demande une donnée de santé nouvelle (chiffrée), une migration et un réglage : lot à part.
- **« À traiter » en un seul bloc et « Tâches » en pleine largeur** attendent la fusion de la PR #186 (étape 10A),
  qui modifie « Qui attend quoi » dans le même fichier.

## Technique

- `src/lib/today.ts` : `sportWeek(workouts, today, trainingWeekdays)` ; `weekOverview` part du jour reçu.
- `src/components/today/sport-week.tsx` : le tableau des pastilles (lu en toutes lettres) et les deux chiffres.
- `src/components/journal/journal-forms.tsx` : `HabitChecklist` accepte `compact`.
- `src/app/(owner)/page.tsx` : les rendez-vous et les échéances du bloc vont d'aujourd'hui à J+6. Les bulles des
  projets comptent toujours les rendez-vous jusqu'au dimanche.
- `src/app/globals.css` : `.habit-circles`, `.sport-week`, `.sport-mark`, tuiles de `.today-fin-cards` et de
  `#projets`, premier souvenir du bandeau.
- Aucune migration, aucune dépendance.

## Tests

- `tests/unit/sport-week.test.ts` : fait, manqué, prévu, repos ; kilomètres ; deux séances le même jour.
- `tests/e2e/lot-14b.spec.ts` : le bloc s'appelle « Les 7 prochains jours » ; le plan 16 vise demain et ne saute
  plus le dimanche.
