# `src/domains/halloffame` — module Hall of Fame et objectifs (lot 6)

La mémoire des réussites : billets, trophées gagnés seuls, bucket list, objectifs de l'année, frise de vie, récap annuel et idée du mois. Cahier des charges : [docs/cahier-des-charges/hall-of-fame.md](../../../docs/cahier-des-charges/hall-of-fame.md). Décision : [ADR 0031](../../../docs/decisions/0031-hall-of-fame.md).

TypeScript pur comme tout le cœur (ADR 0002). Le module **lit** les autres (Sport, Voyages, Agenda, Mails, Documents) par leurs fonctions publiques ; aucun ne l'importe. Les règles sont dans `src/automations/memory-reminders.ts`, les prompts dans `src/ai/prompts/booking.ts`, `monthly-idea.ts` et `year-frame.ts`.

## Fichiers

| Fichier       | Rôle                                                                                                                                                                                                                                                                        | Pur ? |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts`   | Sortes de billets et de trophées, mesures des objectifs, progression et rythme, saisons, mois en français, texte du cadre composé sans IA                                                                                                                                   | oui   |
| `tickets.ts`  | Billets : création (rattachés seuls au voyage de leurs dates, au mail d'origine), modification, retrait, liste filtrée (année, sorte), à venir et passés, nombres par sorte sur une période                                                                                 | non   |
| `bookings.ts` | « Réservation → tout se range » : file des mails « billet », lecture enregistrée (validée), proposition `file_booking`, sa description, et son exécution au clic (billet, agenda, voyage, PDF dans Documents)                                                               | non   |
| `trophies.ts` | Trophées : ajoutés à la main, gagnés une seule fois par code (`awardTrophy`, verrou), trophée qu'un événement fait gagner (`trophyForEvent`), liste, retrait ; plan 43 : objectif sportif inscrit sur option (`inscribeSportGoal`), lien vers sa fiche (`trophySourceHref`) | non   |
| `bucket.ts`   | Bucket list (éléments `goal` de la liste « Lore ») : liste, ajout, renommage, coche datée (`hof.bucket_checked`), retrait, lignes cochées sur une période                                                                                                                   | non   |
| `goals.ts`    | Objectifs de l'année : valeur d'une mesure, liste avec progression, création, modification, retrait, réévaluation (`hof.goal_achieved`)                                                                                                                                     | non   |
| `recap.ts`    | Chiffres d'une année (`yearStats`), récap enregistré, texte du cadre (jamais par-dessus Alex)                                                                                                                                                                               | non   |
| `ideas.ts`    | Idée du mois : lignes candidates (pas une proposée depuis six mois), choix sans IA stable dans le mois, enregistrement                                                                                                                                                      | non   |
| `timeline.ts` | Frise de vie : voyages, billets, trophées, lignes cochées et objectifs atteints, par année ; ancre précise et photo connue de chaque souvenir (plan unique 17)                                                                                                              | non   |

## Tables (migration 0021)

| Table                 | Contenu                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tickets`             | Un billet par élément `ticket` : sorte, lieu, ville, pays, jour et heure, fin, prix, voyage, événement de l'agenda, mail d'origine (un billet par mail), source |
| `booking_extractions` | Lecture d'un mail « billet » par Claude : état (`pending`, `proposed`, `not_booking`, `failed`), essais, ce qui a été lu (validé), proposition, modèle, erreur  |
| `trophies`            | Un trophée par élément `trophy` : code unique (automatique) ou aucun (à la main), sorte, jour, description, élément source                                      |
| `life_goals`          | Un objectif de l'année par élément `goal` : année, mesure, sorte de billet, cible, valeur tenue à la main, état, jour atteint                                   |
| `year_recaps`         | Le récap d'une année : chiffres (JSON), texte du cadre et sa source (`claude`, `sylas`, `alex`)                                                                 |
| `monthly_ideas`       | L'idée d'un mois : ligne de la bucket list, raison, source (`claude`, `sylas`)                                                                                  |

La bucket list n'a pas de table : ce sont les éléments `goal` dont `metadata.list = "lore"` (import Notion du lot 1), cochés dans `metadata.done` et `metadata.doneOn`. Les destinations reprises de la Travel Bucket List de Notion (lot 16, suite) ont en plus une ligne `bucket_details` (statut, continent, type, budget, saison, durée, favori), qui suit la coche. Les proches qui ont l'espace « Bucket list » la lisent par `shared-bucket.ts`, en lecture seule. Codes et étiquettes : `bucket-format.ts`.

## Événements

- **Émis** : `hof.ticket_filed` (sorte, source), `hof.booking_read` (issue), `hof.trophy_earned` (sorte, automatique ou non), `hof.bucket_checked` (coché ou non), `hof.goal_achieved` (mesure), `hof.recap_computed` (année), `hof.idea_proposed` (source), plus `item.*` et `link.*`. Jamais un titre, un lieu ou un montant.
- **Audit** : `hof.ticket_removed`, `hof.trophy_removed`.
- **Écoutés** (règles de `src/automations/memory-reminders.ts`) : `mail.triaged` → « Réservation → tout se range » ; `sport.record_set`, `sport.medal_earned`, `sport.skill_progressed`, `sport.goal_achieved`, `travel.country_discovered`, `hof.bucket_checked`, `hof.goal_achieved` → « Trophées automatiques ». « Idée du mois » et « Récap annuel » sont programmées.

## Règles

- Un mail ne donne qu'un billet ; un mail lu par Claude ne crée **rien** tant qu'Alex n'a pas validé la proposition, et tout se fait alors dans une transaction.
- La référence de réservation n'est jamais gardée.
- Un trophée automatique n'est gagné qu'une fois (code unique) ; retiré, il est archivé et son code reste pris.
- Un texte du cadre ou d'objectif écrit par Alex n'est jamais remplacé par une règle.
- Claude ne choisit l'idée du mois que parmi des références données (`b1`, `b2`…) : il ne peut pas en inventer une.

## Limites

- Les livres lus du récap attendent l'Inventaire (lot 8) : `booksRead` vaut `null` d'ici là.
- Les billets PDF ne sont pas lus par Claude : seul le corps du mail l'est ; le PDF part dans Documents (et Paperless).
