# Atlas — favoris sur la carte ; favori, note et souhaits dans l'export et l'assistant (26/12/2026)

Suite de [la liste de souhaits](2026-12-25-e-atlas-souhaits.md) et de [la fiche d'un lieu](2026-12-25-f-atlas-fiche-lieu.md), qui laissaient ces points de côté. Branche `claude/atlas-favoris-et-souhaits-suite`.

## Ce qui change

- **Carte** : une case « Favoris seulement » dans les filtres (elle n'apparaît que s'il y a un favori situé). Le filtre tient dans l'adresse (`?favoris=1`) et se combine aux autres. Dans les listes sous la carte, un favori porte une étoile.
- **Export complet** (CSV des lieux, JSON) : colonnes « Favori », « Note (sur 5) », et pour un souhait « priorité », « quand », « jours », « budget (€) », « mis de côté (€) ».
- **Assistant**, question sur les souhaits : sous la liste par pays, le détail noté par Alex pour chaque souhait qui en a un, du plus prioritaire au moins (« priorité haute, été 2027, 8 jours, budget 1 200 €, 300 € mis de côté »).

## Règles

- **Jamais dans la version à partager** : ni favori, ni note, ni détail de souhait (un souhait n'y figure d'ailleurs pas du tout).
- **Les envies écrites** (« Ce que je veux y faire, où dormir, où manger ») ne sortent dans aucun export et ne vont pas à l'assistant.
- Avec « Favoris seulement », la carte ne trace pas les liaisons entre étapes : elles pointeraient vers des lieux cachés.
- La réponse de l'assistant sur les souhaits contient des noms de lieux : elle reste marquée comme donnée externe (propositions et actions bloquées dans la conversation), comme avant.
- Budgets des souhaits en euros, écrits comme des nombres dans le CSV (pas de symbole), pour un tableur.

## Comment

- `map.ts` (`MapPin.favorite`), `map-filter.ts` (`favorites`), `export.ts` (`ExportPlace.favorite`, `rating`, `wish`), `answers.ts` (`answerAtlas(…, { wishes })`), outil « voyages » de l'assistant.
- Pas de migration, d'action, de route ni de dépendance.

## Ce que ce lot ne fait pas

- Une couleur propre aux favoris sur la carte (la palette colore les statuts) ; les favoris dans le GeoJSON et le KML.
- Compagnons, liens et tâches d'un souhait en champs séparés ; comparaison avec l'agenda.
