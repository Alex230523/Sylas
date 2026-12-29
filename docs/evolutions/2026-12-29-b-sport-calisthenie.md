# Sport : un onglet Calisthénie

- **Date** : 29 décembre 2026
- **Branche** : `claude/sport-calisthenie`, partie de `main` (`3fe70424`).
- **Demande d'Alex** : « Rajoute un onglet calisthénie dans sport, mais considère ça comme une activité, pas une course ou une salle » ; pouvoir se fixer un objectif, avoir un conseil pour le plan, et suivre les figures et jalons déjà connus.

## Ce qui change

- **Onglet Calisthénie** dans Sport, entre Course et Trek (`/sport/calisthenie`).
- Une séance de calisthénie est **sa propre activité** : elle sort des chiffres de la Salle (aperçu, sections), même quand elle est faite à la salle.
- La page montre :
  - l'aperçu et la liste de ses séances (7, 28 ou 90 jours) ;
  - **Avancement** : pour chaque figure, étapes maîtrisées sur le total, prochaine étape, date de la dernière étape franchie ;
  - **Figures et étapes** : ajouter une figure, ses étapes, avancer ou reculer d'une étape (le même éditeur que dans Plan, qui le garde) ;
  - **Conseil de la semaine** : la figure à mettre en avant et l'ordre de travail ;
  - **Objectifs de calisthénie** en cours (créés dans Progrès).
- **Planifier** : la section « Calisthénie » existe dans le formulaire ; le rendez-vous s'appelle « Calisthénie », sans autre détail.
- La page **Salle** ne montre plus les compétences ; la rotation y prend la largeur.

## Le conseil de la semaine

Calculé sur place par des règles (`src/domains/sport/calisthenics.ts`), sans IA, sans mesure de santé. Il ne lit que les figures, leurs étapes datées et les jours des séances de calisthénie, et dit pourquoi :

1. L'accent va à la figure non terminée qui n'a plus avancé depuis le plus longtemps ; une figure jamais avancée passe avant toutes.
2. Plus de 14 jours sans séance (ou aucune) : il fait reprendre par l'étape déjà maîtrisée avant de viser la suivante.
3. Les autres figures suivent, dans le même ordre.

## Ce qui n'est pas fait

- Le **conseiller de la semaine** (Sport › Conseils, plan 44) ne propose toujours que Salle et Course : y ajouter une séance de calisthénie touche ses règles de répartition et l'inscription dans l'agenda, à faire dans un lot à part.
- Un objectif de calisthénie reste un objectif de volume (nombre de séances) avec des étapes cochées à la main ; il n'est pas relié à une figure.
- La rotation de la Salle n'a pas changé : une arrivée à la salle suivie d'une séance de calisthénie avance toujours la rotation.

## Vérifié

- `tests/unit/sport-calisthenie.test.ts` (sections, avancement, conseil), parcours `sport-calisthenie`.
- `npm run check`, `npm run test:integration`, chaîne de bout en bout complète en UTC (chiffres dans la pull request).
