# 01/01/2027 (j) — Les tableaux qui défilent s'atteignent au clavier

Défaut vu pendant la correction de la palette (#381) et laissé de côté ce jour-là : un tableau large défile dans son cadre, mais au clavier on ne peut pas l'atteindre si rien dedans ne prend le focus (WCAG 2.1.1). Safari ne le corrige pas de lui-même.

## Fait

- 29 tableaux (graphiques « Voir les valeurs », semaine d'Aujourd'hui, journaux, potager, assurance, prises de sang…) portent `tabIndex={0}`, `role="group"` et un nom, « Tableau : … ». Rien ne change à l'écran, sauf le contour de focus.
- `tests/unit/tableaux-clavier.test.ts` refuse un nouveau tableau inatteignable. Règle dans `docs/DESIGN.md`.
- Parcours `telephone` : la semaine prend le focus, et la page d'accueil passe axe à 390 px.
