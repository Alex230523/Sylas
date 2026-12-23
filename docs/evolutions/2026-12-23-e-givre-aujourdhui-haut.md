# 2026-12-23 — E — Style Givre, lot 2A : le haut d'Aujourd'hui

Deuxième lot du style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)) : le haut de la page Aujourd'hui
prend la composition de la maquette validée par Alex (canevas « SYLAS — Aujourd'hui, avant et après »). Le bas de
la page (À traiter, Tâches, Sport, Habitudes, semaine) garde sa composition d'avant jusqu'au lot 2B.

## Ce qui change pour Alex

- **Le titre est la date** (« Mercredi 23 décembre »), en grand, avec le numéro de semaine dessous. Un lecteur
  d'écran entend toujours « Aujourd'hui, mercredi 23 décembre ».
- **La météo est une pastille dans l'en-tête**, à droite du titre : la température en grand, le temps, le lieu,
  les minimum et maximum. Le bloc « Météo et citation » disparaît.
- **« Prochaine chose » est une carte pleine**, en dégradé bleu, à droite du résumé (un tiers de la largeur) :
  le compte à rebours en grand, le titre, l'heure, puis « Ouvrir la fiche » et « Itinéraire » quand il y a un lieu.
- **Le résumé du matin prend les deux tiers**, et la citation du jour se lit en bas de ce bloc.
- **« Mode concentration »** est dans l'en-tête, à droite.
- **« Maintenant », dans Ma journée**, est un bandeau entouré avec une pastille à droite ; la ligne imminente qui
  le suit a une teinte plus légère.
- **Les tuiles de santé** sont en verre, comme les cartes.
- **Sur iPhone**, tout se range en une colonne : titre, mode concentration, saisie, résumé, prochaine chose.

## Technique

- `src/app/(owner)/page.tsx` : en-tête `.today-head` (titre, semaine, météo), citation dans le résumé.
- `src/components/today/next-up.tsx` : la carte « Prochaine chose » et ses deux actions.
- `src/lib/time.ts` : `isoWeek(date)`, le numéro de semaine ISO 8601.
- `src/app/globals.css` : grille de `.today` (2/3 – 1/3), `.today-weather`, `.next-up`, `.briefing-quote`,
  bandeau `.feed-now`, jeton `--hero-ink`.
- Aucune migration, aucune dépendance, aucune donnée nouvelle.

## Tests

- `tests/unit/iso-week.test.ts` : semaines 1, 52 et 53, passages d'année.
- `tests/e2e/lot-14b.spec.ts` (plan 08) : titre visible, carte à droite du résumé, proportions, dégradé.
- `tests/e2e/lot-02.spec.ts`, `tests/e2e/lot-07.spec.ts` : la météo et la citation se lisent à leur nouvelle place.
- `tests/e2e/v7-messages-alertes.spec.ts` : la vérification d'accessibilité des réglages de Messages se fait en
  haut de page. Ce test (étape 09E) et le socle Givre ont été fusionnés le même jour sans se voir : avec les
  nouvelles hauteurs de cartes, un bouton se retrouvait à moitié sous la barre du haut au moment de la mesure, et
  le test échouait sur `main`.

## Reste à faire (lot 2B)

Bloc « À traiter » unique avec ses filtres, bloc Tâches en pleine largeur, suivi de la semaine de sport (salle,
course) avec quatre chiffres, habitudes condensées, « Les 7 prochains jours » à partir d'aujourd'hui, tuiles en
verre de Finances et Projets, mise en avant du Hall of Fame.
