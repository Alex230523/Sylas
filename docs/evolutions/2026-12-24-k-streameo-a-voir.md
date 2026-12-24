# 2026-12-24 — K — Streameo : la liste « À voir »

Fonction nouvelle des maquettes, validée par Alex le 24 décembre (page « À valider » du canevas, planche Streameo).

## Ce qui change pour Alex

- Un bloc **À voir** en bas de la page Streameo : les films, séries et vidéos qu'il a envie de regarder. Pour
  chacun : un genre, un mot libre (« avant le voyage ») et, s'il le veut, un soir prévu.
- Ce qui a un soir prévu passe en tête, le plus proche d'abord. « Vu » barre la ligne, qui reste sept jours sous la
  liste. « Retirer » l'enlève.
- Le bloc existe même avant que Streameo soit branché.

## Choix

- La liste est tenue **à la main, dans SYLAS** : Streameo n'envoie que ce qui est regardé. Rien n'est envoyé à
  Streameo, et finir un film dans Streameo ne coche pas la ligne (les titres ne sont pas rapprochés).
- **SYLAS ne propose pas de date lui-même.** La maquette disait « proposé pour jeudi soir » : ici, c'est Alex qui
  choisit le soir. Une proposition calculée d'après l'agenda est une suite possible.
- Le soir prévu ne crée rien dans l'agenda.
- Les événements disent l'action et le genre, jamais le titre.

## Technique

- Migration `202612241940_streameo_a_voir.sql` : table `media_watchlist`. **À appliquer au prochain déploiement,
  par Alex.**
- `src/domains/streameo/watchlist.ts`, actions `streameo.watchlist.add` / `.seen` / `.remove` (une IA peut ajouter
  et cocher ; retirer passe par validation), routes `/api/streameo/a-voir` et `/api/streameo/a-voir/[id]`,
  `src/components/home/watchlist.tsx`. Aucune dépendance, aucun style nouveau.

## Tests

- Intégration : `tests/integration/streameo-a-voir.integration.ts`.
- Bout en bout : `tests/e2e/streameo-a-voir.spec.ts` (projet `streameo-a-voir`).
