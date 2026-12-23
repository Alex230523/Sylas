# 2026-12-23 — B — Style Givre, lot 1 : le socle

Premier lot du passage de SYLAS au style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)), choisi et
validé par Alex sur maquettes (canevas « SYLAS — Aujourd'hui, avant et après » : toutes les pages, mode nuit,
iPhone). Ce lot pose le socle commun ; il ne recompose aucune page.

## Ce qui change pour Alex

- **Toutes les pages changent d'aspect d'un coup** : cartes en verre aux coins très ronds, posées sur un fond de
  lueurs douces ; plus de grand cadre autour du contenu ; titres de page en grand ; boutons en pastille ; onglets
  soulignés ; police Plus Jakarta Sans.
- **Menu** : en verre clair le jour, anthracite la nuit, toujours repliable en pictogrammes. La page courante est
  une pastille pleine. Il est déplié au départ ; ton choix enregistré (compact ou déplié) n'est pas touché.
- **Mode nuit** : fond bleu nuit, cartes en verre fumé ; les boutons d'action gardent leur bleu plein.
- **iPhone** : le fond s'affiche aussi, la barre du haut est en verre, la barre du bas flotte et s'arrondit.
- **Réglages › Apparence** : la transparence va de 0 à 60 % (36 % au départ). Si tu étais resté à 14 %, tu passes
  à 36 % ; à 0 %, les cartes restent opaques et sans flou.

## Ce qui ne change pas encore

La composition des pages (Aujourd'hui en tête) est celle d'avant : les blocs, leur ordre et leurs tuiles se
recomposent page par page dans les lots suivants, chacun comparé à sa maquette. Les surfaces qui ne sont pas des
cartes (cartes personne, volets des mails, tuiles de chiffres) gardent un fond opaque jusqu'à leur lot.

## Technique

- `src/app/globals.css` : jetons du verre (`--card*`, `--tile*`, `--pill*`, `--accent-solid*`, `--hero*`),
  échelle de texte et de rayons, menu en jetons (`--rail*` redéfinis en sombre), fonds à toutes les largeurs.
- `src/app/fonts.ts` : Plus Jakarta Sans (`@fontsource-variable/plus-jakarta-sans` 5.3.1, dépendance de
  développement comme Inter : le fichier de police est copié à la construction, rien n'est chargé de l'extérieur).
- Migration `202612230914_givre_apparence.sql` (borne et valeurs de départ de la transparence et du menu).
- `tests/unit/design-jetons.test.ts` : garde-fou contre les valeurs écrites en dur.
- `tests/e2e/captures.spec.ts` : captures de nuit (R0 à R4).

## À faire après fusion

`mettre-a-jour.sh` (la migration s'applique au déploiement). Rien d'autre.

## Suite

Lot 2 : la page Aujourd'hui recomposée comme la maquette (ordinateur, nuit, iPhone).
