# Retouches d'interface du 29 décembre

- **Date** : 29 décembre 2026
- **Branche** : `claude/retouches-interface`, partie de `main` (`3fe70424`).
- **Demande d'Alex** : quatre défauts vus à l'usage.

## Ce qui change

| Où                                              | Avant                                                                                                    | Maintenant                                                                                                                                                                      |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Messages : texte d'un message ou d'un brouillon | des `<br><br>` écrits en toutes lettres (LinkedIn par Beeper, texte collé depuis un mail)                | de vrais retours à la ligne, partout où le texte est relu : conversation, aperçu, brouillon, citation, résumé, messages enregistrés, traduction                                 |
| Formulaires : menus déroulants                  | 13 menus (Santé, Maison) gardaient la flèche et la hauteur de Safari, plus petits que le champ d'à côté  | même hauteur et même dessin que les champs                                                                                                                                      |
| Menus de Mails et de Messages                   | « Plateformes », « Projets », « Catégories », « Épinglées » se repliaient déjà, mais rien ne le montrait | un chevron à droite, qui tourne à l'ouverture                                                                                                                                   |
| Aujourd'hui et Sport : « Sport, cette semaine » | un grand vide entre les jours et les chiffres                                                            | les chiffres prennent la place ; chaque tuile dit aussi la **semaine passée** ; une tuile **Régularité** compte les semaines d'affilée avec au moins une séance (à partir de 2) |

## Comment c'est fait

- `src/domains/messages/plain-text.ts` : `plainMessageText` ne touche que `<br>`, les paragraphes et cinq entités, et seulement dans un texte qui porte ces marques ; toute autre balise reste écrite (un message qui parle de code). Appliqué à l'arrivée d'un message et à la lecture : les messages déjà reçus en profitent sans être réécrits.
- `tests/unit/design-jetons.test.ts` : tout `<select>` doit porter la classe `select`.
- `src/lib/today.ts` : `sportWeek` rend `previous` (semaine passée entière) et `streakWeeks`.

## Vérifié

- `npm run check`, `npm run test:integration`, chaîne de bout en bout complète en UTC (chiffres dans la pull request).
- Les quatre écrans regardés en 1 440 px sur la base de test.

## Non vérifié

- Le message précis où Alex a vu les `<br>` : la correction vise la forme qu'il a montrée, pas ce message relu sur son instance.
- Safari, où le défaut des menus déroulants se voyait.
