# 2027-01-01 — F — Réglages, étape 4 (suite) : Système et Mails en quatre étages

Suite de la page Messages. Aucun panneau retiré, aucun réglage modifié, aucune ancre changée, aucune migration.

## Système

- **1 · État** : Système, Version servie, Ce navigateur, Connecteurs, Sécurité, Contextes.
- **4 · Avancé**, replié : Pages lentes, Événements, Feuille de route. Il s'ouvre de lui-même dès qu'une page lente est comptée.
- Pas d'étage Branchements ni Comportement : la page ne règle rien, elle montre. Un étage sans panneau ne s'affiche pas.

## Mails

- **1 · État** : Boîtes branchées (état de chaque boîte, et ses réglages).
- **2 · Branchements** : Brancher une boîte.
- **3 · Comportement** : Signatures, Mon style personnel, Règles de classement, Expéditeurs reliés à une casquette, Expéditeurs bloqués.
- **4 · Avancé**, replié : Applications Google et Microsoft, Mails anciens. Ouvert d'office tant qu'aucune application n'est enregistrée, puisque rien ne se branche sans elle.

## L'étage « Avancé », pour toutes les pages

- Son ouverture de départ vient de la page ; ensuite c'est Alex qui décide (`advanced-fold.tsx`). Sans cela, enregistrer l'application Google repliait l'étage alors qu'il restait Microsoft à saisir — trouvé par le parcours de bout en bout du lot 2.
- Un lien qui vise un panneau replié (`/reglages/mails#anciens` depuis Aujourd'hui, `/reglages/messages#conversations`) déplie l'étage, à l'arrivée comme au changement d'ancre (`open-on-hash.tsx`), sans compter sur le navigateur : Safari ne le fait pas toujours de lui-même.
