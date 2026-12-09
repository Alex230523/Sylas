# 2026-12-09 — A — Graphe des notes

Décision : [ADR 0041](../decisions/0041-graphe-des-notes.md).

## Périmètre

Notes : une vue « Graphe », à la manière d'Obsidian, et un graphe local sur chaque note. Aucune migration, aucune nouvelle dépendance.

## Ce qui a changé

- **Notes › Graphe** (`/notes/graphe`) : les notes en boules, les `[[liens]]` en traits ; les éléments mentionnés (tâches, contacts, livres…) en petites boules grises ; options « éléments mentionnés » et « notes sans lien » ; recherche qui met en avant ; zoom, déplacement, boule qu'on glisse ; survol qui éclaire les voisines ; clic qui ouvre. La même chose en liste.
- **Fiche d'une note** : carte « Graphe local » (deux sauts), avec un lien vers tout le graphe.
- **Code** : `src/domains/notes/graph.ts` (lecture), `src/domains/notes/graph-format.ts` (voisins, filtres, graphe local, mise en place par forces, pur), `src/components/notes/note-graph.tsx` (toile et liste).
- **Démonstration** : onze notes du Homestead, de lecture et du quotidien qui se citent, et mentionnent une tâche, un livre et un contact.
- **Au passage** : le parcours du socle posait une réunion de test à 10 h, qui captait le mémo dicté du parcours du lot 7 quand la suite tournait entre 10 h et 11 h ; elle est maintenant douze heures loin de l'heure du test.

## Tests

- Unitaires (`note-graph.test.ts`) : taille des boules, voisins, filtres, graphe local, spirale de départ, forces (deux notes reliées se rapprochent, deux autres s'éloignent), boule tenue, pointeur.
- Intégration (`note-graph.integration.ts`) : notes et éléments mentionnés, modèles et notes retirées exclus, un seul trait quand deux notes se citent, titre d'un élément de santé caché.
- Bout en bout (lot 7) : la page, la toile bien dessinée, la liste, le graphe local d'une note ; axe sans violation.

## Reste à faire

- Couleur par catégorie de note (avec une légende), si le gris et le bleu ne suffisent plus.
- Traits « proches par le sens », à partir de la recherche par le sens.
