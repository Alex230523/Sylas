# Objectifs et Hall of Fame

| Lot | Difficulté | Urgence | État                       | Identifiant    |
| --- | ---------- | ------- | -------------------------- | -------------- |
| 6   | 3/5        | 2/5     | Livré, en recette (lot 06) | `hall-of-fame` |

La mémoire des réussites : trophées automatiques, billets, frise de vie, objectifs annuels.

## Fonctionnalités

- Trophées automatiques. — **Livré** ([ADR 0031](../decisions/0031-hall-of-fame.md)) : record battu, médaille, compétence maîtrisée et objectif du Sport (depuis le plan unique 43 : seulement si l'option « Inscrire au Hall of Fame » de l'objectif est cochée — non par défaut — et, pour une course, une fois le temps confirmé ; le trophée renvoie à la fiche de l'objectif), nouveau pays, ligne de la bucket list cochée, objectif de l'année atteint ; chacun une seule fois (code unique), rattrapés chaque matin ; trophées ajoutés à la main (un permis, un diplôme…).
- Historique des billets (ciné, concerts, voyages, événements). — **Livré** : 15 sortes, à venir et passés, filtres par année et par sorte, rattachés seuls au voyage de leurs dates, au mail d'origine et à l'événement de l'agenda.
- Frise de vie. — **Livré** : voyages, billets, trophées, lignes cochées et objectifs atteints, année par année.
- Bandeau d'Aujourd'hui (plan unique 17). — **Livré** : le souvenir d'il y a un an en premier, puis les plus récents, avec la couverture du voyage quand SYLAS en connaît une ; chaque carte ouvre la fiche précise (trophée, billet, ligne), ou l'album du voyage. Sans le module Voyages, ni voyages ni photos.
- Objectifs annuels à progression automatique. — **Livré** : mesures calculées (pays, nouveaux pays, voyages, billets, séances, kilomètres, trophées, bucket list) ou tenues à la main ; rythme par rapport à l'année écoulée.
- Récap annuel. — **Livré** : chiffres de l'année et texte du cadre hexagonal (huit lignes), proposé par Claude Sonnet ou composé par SYLAS, réécrit par Alex.
- Bucket list (liste « Lore » de Notion) : lignes ajoutées, renommées, cochées avec leur date ; idée du mois.

## Données et connecteurs

Tous les modules : Sport (records, médailles, compétences, séances, kilomètres), Voyages (lieux, pays, voyages), Mails (réservations triées « billet »), Agenda (week-ends libres pour l'idée du mois). La liste « Lore » (import Notion) est importée dès le lot 1 en objectifs (élément `goal`, `metadata.list = "lore"`), affichés ici comme bucket list. Les livres lus viendront de l'Inventaire (lot 8).

## Automatisations

| Automatisation              | Déclencheur → résultat                                                                                                    | Lot | État  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| Réservation → tout se range | Billet ou réservation (ciné, concert, vol, hôtel) → événement dans l'agenda, souvenir, voyage créé, PDF dans Paperless    | 6   | Livré |
| Trophées automatiques       | Record battu, nouveau pays, 100e séance, skill débloqué, ligne de la bucket list cochée → trophée et notification         | 6   | Livré |
| Idée du mois                | 1er du mois → une ligne de la bucket list proposée selon la saison et l'agenda                                            | 6   | Livré |
| Récap annuel                | 31 décembre → l'année : pays, séances, concerts, livres, trophées ; texte prêt à graver sur le cadre hexagonal de l'année | 6   | Livré |

« Réservation → tout se range » **propose** : Claude Haiku lit le mail sans outil, SYLAS décrit la proposition dans l'Assistant, Alex valide (choix d'Alex au démarrage). Le PDF part dans Documents, qui l'envoie à Paperless. Les livres du récap attendent l'Inventaire (lot 8).

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `ticket` (Billet), `trophy` (Trophée), `goal` (Objectif : de l'année avec `metadata.module = "hall-of-fame"`, ou ligne de la bucket list avec `metadata.list = "lore"`).

## Liens avec les autres modules

Sport (trophées), Voyages (billets, pays, voyages créés par une réservation), Agenda (événement d'un billet, week-ends libres), Mails (réservations), Documents (PDF des billets), Assistant (propositions), Inventaire (livres, lot 8), Cockpit (derniers trophées, idée du mois).

## Notes

Rien de personnel dans les événements `hof.*` (ni titre, ni lieu, ni montant). Claude reçoit : le mail d'une réservation (sans outil), les chiffres de l'année pour le cadre, et les titres de la bucket list pour l'idée du mois. La référence d'une réservation n'est pas gardée.

## Points ouverts

- Livres lus dans le récap : avec l'Inventaire (lot 8).
- Gravure du cadre : le texte est prêt, l'envoi au graveur reste manuel.

## Contrat du module

Détail technique : [src/domains/halloffame/README.md](../../src/domains/halloffame/README.md).

- **Tables** (migration 0021) : `tickets`, `booking_extractions`, `trophies`, `life_goals`, `year_recaps`, `monthly_ideas`.
- **Événements émis** : `hof.ticket_filed`, `hof.booking_read`, `hof.trophy_earned`, `hof.bucket_checked`, `hof.goal_achieved`, `hof.recap_computed`, `hof.idea_proposed`, plus `item.*` et `link.*`.
- **Événements écoutés** : `mail.triaged` (« Réservation → tout se range ») ; `sport.record_set`, `sport.medal_earned`, `sport.skill_progressed`, `sport.goal_achieved`, `sport.goal_confirmed`, `travel.country_discovered`, `hof.bucket_checked`, `hof.goal_achieved` (« Trophées automatiques »).
- **Objectifs réunis** ([ADR 0074](../decisions/0074-objectifs-reunis.md)) : le module s'appelle « Objectifs » dans le menu ; `/objectifs` (aperçu : résumé, à surveiller, perso, sport), `/objectifs/perso` (lecture comptée depuis la bibliothèque, objectifs de l'année), `/objectifs/sport` (en cours et passés), puis le Hall of Fame en dernier onglet avec ses propres onglets. Lecture seule : `src/domains/objectives`. **Apprendre** ([ADR 0075](../decisions/0075-apprendre.md)) : compétences et domaines, liste d'envies, durée visée, échéance, plan par étapes, temps saisi et séances de concentration des tâches reliées ; fiche `/objectifs/perso/apprendre/[id]` ; tables `learning_goals`, `learning_steps`, `learning_time` ; routes `/api/objectifs/apprendre` (+ `/[id]`, `/[id]/etapes`, `/[id]/temps`, `/[id]/taches`), `/api/objectifs/etapes/[id]`, `/api/objectifs/temps/[id]` ; événement `objective.learning_changed`. Un bloc « En cours de lecture » dans la Bibliothèque et dans Perso. **Carrière** ([ADR 0076](../decisions/0076-objectifs-de-carriere.md)) : `/objectifs/carriere`, un cadre par projet de SYLAS qui a un objectif et un cadre « Mon emploi », deux par deux ; mesure facultative tenue à la main ; table `career_goals` ; routes `/api/objectifs/carriere` (+ `/[id]`) ; événement `objective.career_changed`. **Finance** ([ADR 0077](../decisions/0077-objectifs-de-finance.md)) : `/objectifs/finance`, épargne visée, apport pour un achat (bien à l'étude), patrimoine net cible, budget à tenir ; montants lus dans Finances ou tenus à la main ; tables `finance_goals`, `finance_goal_accounts` ; routes `/api/objectifs/finance` (+ `/[id]`) ; événement `objective.finance_changed`. **Pilotage** ([ADR 0078](../decisions/0078-pilotage-des-objectifs.md)) : `/objectifs/pilotage`, objectifs en cours par rythme, prochaine action (une tâche reliée), bilan du mois ; table `objective_reviews` ; routes `/api/objectifs/prochaine-action`, `/api/objectifs/bilans` ; événements `objective.next_action_set`, `objective.review_saved`.
- **Écrans** : `/hall-of-fame`, `/hall-of-fame/billets`, `/hall-of-fame/objectifs`, `/hall-of-fame/bucket-list`, `/hall-of-fame/frise`, `/hall-of-fame/recap`, propositions de l'Assistant, panneau « Hall of Fame » du cockpit.
- **Routes** : `/api/hall-of-fame/billets` (+ `/[id]`), `/api/hall-of-fame/trophees` (+ `/[id]`), `/api/hall-of-fame/objectifs` (+ `/[id]`), `/api/hall-of-fame/bucket-list` (+ `/[id]`), `/api/hall-of-fame/recap` (+ `/[annee]`) ; la proposition `file_booking` passe par `/api/assistant/proposals/[id]`.
- **Prompts** : `src/ai/prompts/booking.ts`, `monthly-idea.ts`, `year-frame.ts` (et `travel-journal.ts` pour le carnet).
- **Tests** : `tests/unit/hall-of-fame.test.ts`, `tests/integration/hall-of-fame.integration.ts`, parcours E2E « lot-6 ».
- **Recette** : [VERIFICATION-06.md](../recette/VERIFICATION-06.md).
