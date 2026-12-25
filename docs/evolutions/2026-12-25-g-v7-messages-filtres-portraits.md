# 2026-12-25 — G — Communication V7, étape 16B : filtres à plusieurs valeurs, portraits de groupe

MSG5, MSG6 et MSG7 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- **Filtres** : cocher plusieurs plateformes, types, projets, catégories, contacts ou comptes. Dans une famille, les valeurs
  s'ajoutent ; entre familles, elles se combinent.
- Les filtres actifs restent écrits sous la recherche, se retirent un par un, et se retrouvent en revenant de Contacts.
- Le résumé suit ces filtres : ses nombres et « Marquer lus » ne portent que sur ce qu'il montre.
- **Groupes** : le portrait réunit les initiales de trois personnes au plus qui y ont écrit récemment ; leurs noms sont dans
  l'en-tête, et chaque auteur a sa pastille au-dessus de ses messages.

## Choix

- Seules les valeurs présentes dans la liste sont proposées.
- Le choix est gardé dans l'onglet du navigateur, jamais le texte cherché. Un lien direct ouvre toujours sa conversation.
- Un résumé filtré ne fait pas avancer « Depuis ma dernière consultation » : ce qu'il masque n'a pas été vu.
- Un auteur n'est qu'un nom : il n'est pas rapproché d'une fiche, un homonyme montrerait la mauvaise photo. Rien pour une
  conversation privée. Aucun effectif : les sources ne le donnent pas.

## Corrigé au passage

- Sur téléphone, « ← Conversations » menait parfois au résumé, et « ← Résumé » à la liste.

## Technique

- Aucune migration. `portraits.ts` lit douze messages par groupe : environ 12 ms pour 150 groupes sur la machine de test.

## Ce qui reste

- Photo réelle d'un groupe et liste de ses membres : non transmises par la relève. Suppression « pour moi / pour tous ».
