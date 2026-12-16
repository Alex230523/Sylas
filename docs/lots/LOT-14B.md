# Lot 14B — Interface : menu latéral et page Aujourd'hui

- **Branche** : `lot-14b-interface`
- **Livré le** : 16 décembre 2026, pour recette
- **Modules** : coquille, page d'accueil (ex-cockpit), Réglages › Système, mode concentration
- **Demande d'Alex** : l'interface est « très très massive » une fois devant les yeux. Maquettes validées dans le canvas « SYLAS — ergonomie et allègement » (planches Main et Aujourd'hui, version 2/3).
- **Pourquoi 14B** : un lot intercalé, comme le 12B, pour ne pas renuméroter les lots 15 à 23 du [Masterplan](../MASTERPLAN.md) et les ADR qui les citent.

## Périmètre livré

| Fonction                                                                                                                           | Où                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Menu latéral fixe : recherche, entrées du quotidien, six sections dépliables, état de SYLAS et heure ; barre du haut sur téléphone | `src/components/shell/nav.tsx`, `sitemap.ts`, `src/app/(owner)/layout.tsx` |
| Couleurs des casquettes décidées par Alex ; Powerchair Manager devient Parasport Manager                                           | migration `0034_couleurs_des_contextes.sql`, textes de `src`               |
| Page Aujourd'hui : moment (matin, journée, soir), filtre par casquette, bandeau « Prochaine chose »                                | `src/app/(owner)/page.tsx`, `src/components/today/`                        |
| Fil de la journée (rendez-vous, tâches à heure fixe, prises) avec fenêtre de détail                                                | `day-feed.tsx`, `src/components/dialog.tsx`                                |
| Santé et sport ; À valider, Mails et Notifications deux par deux                                                                   | `page.tsx`                                                                 |
| À savoir, SYLAS a remarqué, prises, habitudes (et leur historique), tâches, qui attend quoi                                        | `page.tsx`                                                                 |
| Semaine (conflits, journées chargées, échéances), finances, projets à bulles, Hall of Fame avec « il y a un an »                   | `week.tsx`, `projects.tsx`, `src/lib/today.ts`                             |
| Réglages › Système : santé des services, journal d'événements, contextes, sécurité, feuille de route, connecteurs                  | `src/app/(owner)/reglages/systeme/page.tsx`                                |
| Mode concentration : une tâche, un minuteur, « Terminé » qui la coche                                                              | `src/app/(owner)/concentration/page.tsx`, `focus-timer.tsx`                |

## Tests

- Unitaires : `tests/unit/today.test.ts` (calculs purs de `src/lib/today.ts`).
- Bout en bout : `tests/e2e/lot-14b.spec.ts` (fil et fenêtre, conflit de la semaine, filtre par casquette, bulle d'un projet, mode concentration) ; `socle.spec.ts` (menu latéral, moments, Réglages › Système) et les parcours des lots 2 à 8, adaptés à la nouvelle page.
- Recette : [VERIFICATION-14B.md](../recette/VERIFICATION-14B.md).

## Données

Une migration : `0034_couleurs_des_contextes.sql` change la couleur des six contextes et le nom de Parasport Manager **seulement s'ils ont encore leur valeur d'origine** (une couleur choisie par Alex dans les réglages n'est pas écrasée). Aucun événement nouveau : la page lit, et les gestes qu'elle offre (cocher une tâche, une habitude, une prise, valider une proposition) passent par les routes existantes.

## Règles de la page

- **Uniquement des données réelles.** Un bloc dont le module est éteint disparaît ; un chiffre de projet que l'application ne fournit pas encore est annoncé « pas encore branché ».
- **Bulles d'un projet** (`projectBubbles`) : rouge = tâche ouverte prévue ou due aujourd'hui ou avant ; jaune = autre tâche ouverte ; bleu = rendez-vous du contexte d'ici dimanche ; vert = ni rouge ni jaune. Les contextes perso, santé et sport ne sont pas des projets.
- **Journée chargée** : six heures de rendez-vous ou cinq rendez-vous. **Conflit** : deux rendez-vous à heure fixe qui se chevauchent (un rendez-vous annulé ne compte pas).
- **Santé** : la page ne montre aucune mesure (poids, tension, VO2 max) ; elles restent dans la zone protégée. Les prises gardent leur règle : une heure et un nombre, jamais un nom.
- Le moment se choisit à l'heure de Bruxelles (matin avant midi, soir dès 18 h) ou par l'adresse (`/?moment=soir`), utile pour un favori.

## Limites

- Les fenêtres de détail des habitudes et des projets (Tigerstorm : défraiements, sponsors, subsides ; Prêt : revenus et repères fiscaux) viennent dans la pull request suivante ; une carte de projet mène pour l'instant à ses tâches.
- La météo reste le lieu choisi dans Réglages › IA (Bruxelles par défaut) ; la position de l'iPhone et les suppositions (« tu étais à la salle ») attendent les lots des agents et du hors-ligne.
- « Il y a un an » ne lit que les trophées ; les souvenirs de voyage et le journal suivront.
- Le filtre par casquette ne cache que ce qui porte un contexte : une notification ou un mail n'en a pas.

## Retour arrière

Revenir au commit précédent rend l'ancien cockpit et la barre de navigation. La migration n'a rien supprimé : remettre les anciennes couleurs se fait dans Réglages › Contextes.
