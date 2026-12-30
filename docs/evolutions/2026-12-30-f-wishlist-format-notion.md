# 2026-12-30 — F — Inventaire, étape 2 : la wishlist au format de la page Notion

Deuxième étape de la refonte d'Inventaire demandée par Alex le 30/12.

## Ce qui change pour Alex

- La wishlist est en **cartes** : nom (lien vers la boutique), prix, priorité, catégories, description.
- Les **cinq priorités d'Alex**, avec ses mots : « Alex très heureux », « Alex heureux », « Nécessité pour le travail », « Utile pour objectif perso », « Quand je serai riche ». « Pourquoi pas » reste pour les envies d'avant.
- Une envie peut avoir **plusieurs catégories** (sport et tech) ; elles se tapent séparées par des virgules, celles déjà utilisées sont proposées.
- Trois vues : **Par priorité**, **Par catégorie** (une envie apparaît sous chacune des siennes), **Obtenues**.
- Un bouton **« + Ajouter une envie »** ouvre l'ajout dans une fenêtre ; **« Modifier »** sur chaque carte ouvre la même fiche, remplie.
- L'import depuis Notion garde chaque priorité et toutes les catégories reliées.

## Reprendre les envies de Notion

Sur le Mac, après la mise à jour, avec le jeton Notion des imports (`NOTION_TOKEN_FILE`, voir `docs/runbooks/importer-depuis-notion.md`) :

```bash
npm run import:notion -- --wishlist 660076d7e30283998e73014b2b840710            # essai : rien n'est écrit
npm run import:notion -- --wishlist 660076d7e30283998e73014b2b840710 --appliquer
```

Rejouable : une envie déjà importée n'est pas doublée. Une envie importée avant cette étape, et jamais retouchée dans SYLAS, reçoit sa vraie priorité et toutes ses catégories ; une envie obtenue ou changée par Alex reste telle quelle. Les images de Notion ne sont pas reprises (leurs adresses expirent).

## Choix

- Migration `202612301326_wishlist_priorites_categories` : deux priorités de plus (`work`, `goal`) et une colonne `categories` (huit au plus), remplie depuis l'ancienne catégorie. `category` reste : c'est la première, celle que lit la wishlist des proches.
- Les proches voient les nouveaux libellés de priorité ; rien d'autre ne change pour eux (« déjà pris » reste invisible pour Alex).
- Aucune donnée personnelle dans le dépôt : les envies viennent de Notion par l'import, pas d'un fichier.

## Limites

- Pas de photo sur les cartes.
- Le lien public de la wishlist (sans compte) est l'étape 8.
