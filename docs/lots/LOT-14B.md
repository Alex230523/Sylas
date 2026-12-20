# Lot 14B — Interface : menu latéral et page Aujourd'hui

- **Branche** : `lot-14b-interface`
- **Livré le** : 16 décembre 2026, pour recette
- **Modules** : coquille, page d'accueil (ex-cockpit), Réglages › Système, mode concentration
- **Demande d'Alex** : l'interface est « très très massive » une fois devant les yeux. Maquettes validées dans le canvas « SYLAS — ergonomie et allègement » (planches Main et Aujourd'hui, version 2/3).
- **Pourquoi 14B** : un lot intercalé, comme le 12B, pour ne pas renuméroter les lots 15 à 23 du [Masterplan](../MASTERPLAN.md) et les ADR qui les citent.

## Périmètre livré

| Fonction                                                                                                                                                          | Où                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Menu latéral fixe : recherche, entrées du quotidien, cinq sections dépliables (six avant le plan unique 02), état de SYLAS et heure ; barre du haut sur téléphone | `src/components/shell/nav.tsx`, `sitemap.ts`, `src/app/(owner)/layout.tsx` |
| Couleurs des casquettes décidées par Alex ; Powerchair Manager devient Parasport Manager                                                                          | migration `0034_couleurs_des_contextes.sql`, textes de `src`               |
| Page Aujourd'hui : moment (matin, journée, soir), filtre par casquette, bandeau « Prochaine chose »                                                               | `src/app/(owner)/page.tsx`, `src/components/today/`                        |
| Fil de la journée (rendez-vous, tâches à heure fixe, prises) avec fenêtre de détail                                                                               | `day-feed.tsx`, `src/components/dialog.tsx`                                |
| Santé et sport ; À valider, Mails et Notifications deux par deux                                                                                                  | `page.tsx`                                                                 |
| À savoir, SYLAS a remarqué, prises, habitudes (et leur historique), tâches, qui attend quoi                                                                       | `page.tsx`                                                                 |
| Semaine (conflits, journées chargées, échéances), finances, projets à bulles, Hall of Fame avec « il y a un an »                                                  | `week.tsx`, `projects.tsx`, `src/lib/today.ts`                             |
| Réglages › Système : santé des services, journal d'événements, contextes, sécurité, feuille de route, connecteurs                                                 | `src/app/(owner)/reglages/systeme/page.tsx`                                |
| Mode concentration : une tâche, un minuteur, « Terminé » qui la coche                                                                                             | `src/app/(owner)/concentration/page.tsx`, `focus-timer.tsx`                |

## Suite : les fenêtres (deuxième pull request)

| Fonction                                                                                                                                                                  | Où                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Une carte de projet s'ouvre en fenêtre par-dessus Aujourd'hui ; son adresse (`/projets/tigerstorm`) ouverte directement donne une page entière                            | `src/app/(owner)/@modal`, `projets/[id]`, `src/components/route-dialog.tsx`             |
| Toute fenêtre : à faire et rappels (tâches du contexte, tâches et demandes de ses applications), chiffres du méga hub sur 7 jours, 1 mois, 1 an                           | `src/server/project-window.ts`, `src/components/business/project-window.tsx`            |
| Tigerstorm : mes défraiements (coach volontaire, travailleur social) avec plafond, reste, journées possibles, date prévue du plafond, alertes à 80 et 95 %                | `src/domains/business/`, migration `0035`                                               |
| Tigerstorm : sponsors (nom, montant, versement) et subsides (montant, prochaine démarche) ; le détail au clic (conditions, depuis, contrat, fiche contact)                | `project_funding`                                                                       |
| Prêt : ce que la société me rapporte (droits d'auteur et plafond annuel, dividendes, précompte, versements) et repères fiscaux datés, sourcés et validés (plan unique 34) | `income_payouts`, `income_payout_receipts`, `tax_parameter_validations`, `tax-notes.ts` |
| Historique des habitudes en fenêtre : 14 jours, un mois (une case par jour) ou l'année (une case par mois avec son taux), série en cours                                  | `src/app/(owner)/journal/historique`, `src/components/journal/habit-history.tsx`        |

Les chiffres d'un projet n'ont d'historique qu'à partir de cette version : chaque synchronisation du méga hub garde désormais la valeur du jour (`hub_metric_snapshots`). Avant deux valeurs, la fenêtre écrit « Pas encore d'historique ».

## Finitions d'après la maquette (16 décembre)

Une comparaison avec la maquette « Version 2 » du 15 décembre a relevé sept écarts. Voici ce qui a été corrigé (branche `cockpit-finitions`) :

| Écart                                                     | Correction                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « Bonsoir Alex » dans le briefing du matin                | Chaque bloc du moment salue à sa façon (`momentGreeting`) : bonjour le matin et la journée, bonsoir le soir, quelle que soit l'heure d'affichage.                                                                                                                                      |
| Bandeau « Prochaine chose » sans actions                  | **Itinéraire** (Plans d'Apple) quand le rendez-vous a un lieu, et **Mode concentration** toujours à portée.                                                                                                                                                                            |
| Grand vide sous « À valider »                             | Les Tâches passent en colonnes (En retard, Aujourd'hui, Bientôt) sur toute la largeur, sous la grille. À gauche, « À valider » puis « Qui attend quoi » ; à droite, « Mails à traiter » sur toute la hauteur. Les Notifications vont dans la colonne de droite, à la place des Tâches. |
| Santé et sport sans graphe                                | Les séances des huit dernières semaines, en barres (avec le même tableau pour un lecteur d'écran). Toujours aucune mesure de santé.                                                                                                                                                    |
| Finances : un solde par budget seulement                  | Solde des comptes, entrées et sorties du mois, reste du mois, puis les cinq plus grosses dépenses par catégorie en barres (`monthFlow`, sans virements ni hors budget).                                                                                                                |
| La semaine sans légende ni proposition                    | Légende des casquettes présentes ; pour un conflit à venir, « SYLAS propose » le jour le plus libre et ouvre l'agenda de ce jour. SYLAS ne déplace rien lui-même.                                                                                                                      |
| Projets : chiffres et évolution sur 7 jours, 1 mois, 1 an | Pas encore : les chiffres viennent des applications branchées au méga hub (Parasport Manager, Prêt, Volte). Le choix de période viendra avec eux.                                                                                                                                      |

Le 16 décembre au soir, d'autres retours d'Alex :

- **Santé et sport** a les vues de la maquette : Séances, Course et Forme, par semaine (8), mois (12) ou année (5), avec total, moyenne, record et périodes actives (`sportSeries`, `src/components/today/sport-views.tsx`). La vue « Santé générale » de la maquette (poids, pouls, VO2 max) n'est pas reprise telle quelle : ces chiffres restent dans la zone santé (ADR 0024). « Forme » n'en montre que le niveau et ses raisons, sans chiffre.
- **La semaine** ne marque plus aujourd'hui par un fond jaune (qui était en fait celui d'une journée chargée) : fond bleu pâle, jour en bleu, étiquette « Aujourd'hui ». « Journée chargée » devient une étiquette.
- **Boutons et effets** : survol et clic des boutons, confettis quand une tâche est faite ou une proposition validée, avion de papier quand un message part (voir DESIGN.md, « Mouvement »).
- **Méga hub** rejoint les entrées du haut du menu latéral.
- **Mode concentration** suit la maquette « Version 3 » : plein écran sombre sans menu, casquette et titre en grand, sous-tâches à cocher sur place, éléments liés, minuteur en anneau avec « Terminé », « Pause » et « + 10 min », puis en bas le prochain rendez-vous et ce qui attendra la fin (mails à traiter, notifications non lues). SYLAS ne coupe pas les notifications de l'iPhone : c'est le mode Concentration d'Apple qui le fait.
- **Sur iPhone**, une barre d'onglets en bas, comme la maquette « Sur iPhone » : Aujourd'hui, Agenda, « + » (vers la capture), À traiter (mails) et Tout (le menu complet). Elle n'existe que sous 700 px ; le bas des pages lui laisse sa place.
- **Historique des habitudes** : sous la grille, une carte par habitude (taux tenu sur la période, une barre par jour ou par mois, série en cours), et la règle qui la coche seule à la place de la fréquence quand il y en a une. Les graphes de la maquette en pages lues, minutes de méditation ou heure du dernier écran demanderaient des valeurs que les habitudes ne gardent pas (elles sont cochées ou non).
- **Tour des boutons** : `tests/e2e/boutons.spec.ts` ouvre chaque page du menu et de Réglages, vérifie que chaque bouton visible a un nom, clique les commandes sans risque (vues, périodes, dépliables) et suit chaque lien interne.

- **Rien ne déborde sur téléphone** : le tour des boutons ouvre aussi chaque page à 390 px et nomme ce qui dépasse à droite. Il a trouvé trois défauts, corrigés : le tableau caché du graphe du sport (un tableau ne se réduit pas à 1 px, il est maintenant dans un bloc masqué), l'historique des habitudes (le conteneur des vues portait la classe « switch » de l'interrupteur, devenue `switcher`) et le tableau des plantes du dossier de transmission (dans un cadre qui défile).
  Le Homestead ne figure plus dans « Projets » (demande d'Alex, 16 décembre) : ses rappels (potager, terrains) restent dans « À savoir ».

Restent aussi hors de cette page, faute de données : les mouvements « à venir » et le « prévu au 31 » (Actual ne transmet pas encore les échéances programmées), et les mesures de santé (choix de sécurité).

## Tests

- Unitaires : `tests/unit/today.test.ts` (calculs purs de `src/lib/today.ts`) ; `tests/unit/business.test.ts` (défraiements, seuils, versements, évolution d'un indicateur, cases de l'historique des habitudes).
- Intégration : `tests/integration/business.integration.ts` (plafonds 2026, alertes une seule fois par seuil, sponsors et subsides, versements, rien de nominatif dans les événements) ; `hub.integration.ts` (valeur du jour gardée).
- Bout en bout : `tests/e2e/lot-14b.spec.ts` (fil et fenêtre, conflit de la semaine, filtre par casquette, bulle d'un projet, mode concentration ; fenêtre Tigerstorm avec un sponsor et une journée défrayée ; page Prêt avec un versement ; historique des habitudes) ; `socle.spec.ts` (menu latéral, moments, Réglages › Système) et les parcours des lots 2 à 8, adaptés à la nouvelle page.
- Recette : [VERIFICATION-14B.md](../recette/VERIFICATION-14B.md).

## Données

Migration `0035_fenetres_des_projets.sql` : voir [src/domains/business/README.md](../../src/domains/business/README.md). Les montants 2026 du volontariat viennent de l'indexation publiée ; le maximum du travailleur social est celui donné par Alex.

Une migration : `0034_couleurs_des_contextes.sql` change la couleur des six contextes et le nom de Parasport Manager **seulement s'ils ont encore leur valeur d'origine** (une couleur choisie par Alex dans les réglages n'est pas écrasée). Aucun événement nouveau : la page lit, et les gestes qu'elle offre (cocher une tâche, une habitude, une prise, valider une proposition) passent par les routes existantes.

## Règles de la page

- **Uniquement des données réelles.** Un bloc dont le module est éteint disparaît ; un chiffre de projet que l'application ne fournit pas encore est annoncé « pas encore branché ».
- **Bulles d'un projet** (`projectBubbles`) : rouge = tâche ouverte prévue ou due aujourd'hui ou avant ; jaune = autre tâche ouverte ; bleu = rendez-vous du contexte d'ici dimanche ; vert = ni rouge ni jaune. Les contextes perso, santé et sport ne sont pas des projets.
- **Journée chargée** : six heures de rendez-vous ou cinq rendez-vous. **Conflit** : deux rendez-vous à heure fixe qui se chevauchent (un rendez-vous annulé ne compte pas).
- **Santé** : la page ne montre aucune mesure (poids, tension, VO2 max) ; elles restent dans la zone protégée. Les prises gardent leur règle : une heure et un nombre, jamais un nom.
- Le moment se choisit à l'heure de Bruxelles (matin avant midi, soir dès 18 h) ou par l'adresse (`/?moment=soir`), utile pour un favori.

## Limites

- Finances : pas de mouvements « à venir » ni de « prévu au 31 » tant que SYLAS ne lit pas les échéances programmées d'Actual.
- Finances du club (revenus et dépenses de la saison) : pas encore, il faut relier le budget Actual du club à son contexte.
- Joueurs, coachs, classement, prochain match : viendront de Parasport Manager quand il sera branché au méga hub ; la fenêtre affiche ce que l'application envoie, sans rien inventer.
- La part des droits d'auteur dans tes revenus (30 % au plus) n'est pas calculée : SYLAS ne connaît pas tes autres revenus. Les repères fiscaux n'entrent dans un calcul qu'une fois validés (plan unique 34).
- La météo reste le lieu choisi dans Réglages › IA (Bruxelles par défaut) ; la position de l'iPhone et les suppositions (« tu étais à la salle ») attendent les lots des agents et du hors-ligne.
- « Il y a un an » ne lit que les trophées ; les souvenirs de voyage et le journal suivront.
- Le filtre par casquette ne cache que ce qui porte un contexte : une notification ou un mail n'en a pas.

## Retour arrière

Revenir au commit précédent rend l'ancien cockpit et la barre de navigation. La migration n'a rien supprimé : remettre les anciennes couleurs se fait dans Réglages › Contextes.
