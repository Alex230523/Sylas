# Agenda

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 1   | 3/5        | 5/5     | Livré, en recette (lot 01) | `agenda`    |

Une extension d'Apple Calendar, synchronisée dans les deux sens : SYLAS ne remplace pas le calendrier de l'iPhone, il l'enrichit.

## Fonctionnalités

- Ajout, modification et suppression synchronisés dans les deux sens avec Apple Calendar. — **Livré** ([ADR 0014](../decisions/0014-agenda-deux-sens.md)).
- Couleurs par contexte. — **Livré** (un contexte par calendrier, Réglages › Agenda).
- Casquettes du 17 décembre 2026 (demande d'Alex) : Santé en rose, Sport en gris (casquette à part, liée à la santé par ses habitudes), Tigerstorm d'un orange plus vif ; **sous-casquettes** de Perso : Couple, Famille, Amis (avec « Teuf » d'Apple Calendar) et Vacances ; **Foyer** (« Ménage » d'Apple Calendar : courses, soin de soi, nettoyage). Filtrer sur une casquette montre aussi ses sous-casquettes ; une sous-casquette se choisit dans Réglages › Contextes (« Rangée sous »), sur un seul niveau. Les calendriers déjà connus prennent la casquette de leur nom (migration 0049). — **Livré**.
- Rendez-vous perso rangés par cercle : un rendez-vous « Perso » avec une personne du carnet étiquetée partenaire, famille ou ami (invitée, ou nommée dans le titre) passe dans Couple, Famille ou Amis ; une seule fois, et rien si deux cercles conviennent (règle « Rendez-vous perso rangés par cercle »). — **Livré**.
- Jours fériés belges, fêtes religieuses, fêtes courantes (Saint-Valentin, fêtes des mères et des pères, Halloween, Saint-Nicolas…) et anniversaires du carnet, en tête de chaque journée de la semaine. Calculés par SYLAS (`src/lib/special-days.ts`), jamais écrits dans Apple Calendar. — **Livré**.
- Un rendez-vous qui fait une habitude (« Méditation », « Running », « Basic-Fit »…) la coche depuis le fil d'Aujourd'hui. — **Livré**.
- Glisser une tâche dans un créneau. — **Livré** (vue semaine ; bouton « Planifier » au clavier et sur iPhone).
- Changer un bloc de nature (1er janvier 2027) : « Transformer en tâche » sur un événement, « Transformer en événement » sur une tâche, dans la fenêtre du bloc, sur la fiche de l'événement et sur la fiche de la tâche. Le bloc garde son créneau et ses liens ; la tâche d'un bloc redevenu événement est archivée, jamais supprimée. Une série, une journée entière, une séance de sport prévue, un objectif de course, une tâche répétée ou avec des sous-tâches ouvertes ne se transforment pas, et la page dit pourquoi (`src/automations/event-task.ts`).
- Carnet des tâches sans créneau (17 décembre 2026) : un tiroir discret à côté de la semaine, « Sans date » puis « Échéance, pas encore de créneau » ; on glisse une tâche dans la grille ou on clique « Choisir » pour un petit calendrier (jour seul : « à faire ce jour-là » ; jour et heure : créneau dans l'agenda). — **Livré**. Dans l'autre sens (17 décembre, demande d'Alex) : un créneau né d'une tâche, ou une tâche d'une période de flow, se glisse sur le carnet pour y revenir ; la tâche perd son jour, quitte sa période, et ses créneaux à venir sont retirés de l'agenda (les passés restent). Au clavier : « Remettre au carnet » sur la page de la tâche (action `tasks.unplan`, sur validation pour une IA).
- Alerte de conflit avant de poser une tâche : « Tu as déjà « X » (10:00–11:00) à ce moment », dans le carnet, la fiche d'une tâche et la tâche détaillée. Un avertissement, pas un refus. — **Livré** (`GET /api/agenda/occupation`).
- Périodes de flow (17 décembre 2026) : des blocs récurrents de travail concentré (« du lundi au vendredi, 9 h–11 h »), posés en fond hachuré dans la semaine. Ils **restent dans SYLAS** : pas d'envoi vers Apple Calendar, et ils ne comptent pas comme « déjà pris ». On y glisse une tâche du carnet, ou on la range au clavier sous la semaine ; la tâche est alors « à faire » ce jour-là, sans rendez-vous. SYLAS propose chaque matin de quoi remplir les périodes qui ont de la place (les tâches les plus urgentes qui y tiennent, avec 15 % de marge ; 30 min pour une tâche sans durée) ; Alex valide dans « À valider ». — **Livré**.
- Tâches liées à chaque événement (préparation, suivi). — **Livré** (modèles automatiques et ajout depuis la fiche de l'événement).
- Calendrier de Parasport Manager (matchs, entraînements) intégré. — **Livré** (abonnement .ics en lecture seule).

- Communication V7, étape 02 (21/12/2026) : participants d'un événement, occurrence par occurrence (`calendar_participants`, `src/domains/calendar/participants.ts`). Trois informations distinctes : réponse à l'invitation, présence effective (sur place, à distance, absent), rencontre. Une rencontre suppose une présence sur place confirmée par Alex ; une invitation acceptée n'en est jamais une ; une série récurrente n'est jamais marquée en entier ; rien n'est écrit chez le fournisseur du calendrier. — **Livré** (modèle, action `agenda.participation.set`, tests ; écran à l'étape 06).
- Communication V7, étape 06A (21/12/2026) : section Participants de la fiche d'un événement, occurrence par occurrence. Invités du carnet (réponse PARTSTAT du calendrier) et personnes reliées proposés sans rien écrire ; « À confirmer » après l'événement, en lot avec exceptions ; pas de rencontre en lot pour un grand événement (plus de 12 personnes) ni un appel vidéo ; ajout sans invitation ; un événement annulé n'accepte qu'une absence ; rien n'est écrit chez le fournisseur ni montré au calendrier partagé. — **Livré**.

## Données et connecteurs

iCloud CalDAV (mot de passe d'application) — connecteur `icloud-caldav`, deux sens ; calendrier de Parasport Manager — connecteur `pcm-calendar`, lecture seule ([runbook](../runbooks/connecter-apple-calendar.md)).

Depuis le lot 20 : Google Agenda — connecteur `google-caldav`, deux sens, un par compte Google. Même moteur que l'agenda iCloud (CalDAV), avec un jeton OAuth de l'application Google des mails au lieu d'un mot de passe ([runbook](../runbooks/brancher-google-agenda.md)).

## Automatisations

| Automatisation                   | Déclencheur → résultat                                                                                                                                                         | Lot | État                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ------------------------------------------------------------------------ |
| Événement → préparation et suivi | Réunion, match ou voyage dans l'agenda → tâches de préparation créées avant (depuis un modèle), tâches de suivi après, toutes liées à l'événement                              | 1   | Livré (modèles « Match Tigerstorm », « Réunion » coupé ; voyage : lot 6) |
| Calendrier Tigerstorm            | Abonnement au calendrier de Parasport Manager → matchs et entraînements dans l'agenda, avec leurs tâches (transport, matériel)                                                 | 1   | Livré                                                                    |
| Semaine planifiée                | Dimanche → créneaux proposés pour les tâches prioritaires et les séances ; validation en un clic, SYLAS les écrit dans Apple Calendar                                          | 2   | Livré (dimanche 17 h ; séances : lot 5)                                  |
| Périodes de flow à remplir       | Chaque matin (6 h 45), les périodes de flow d'aujourd'hui et de demain qui ont de la place → des tâches du carnet proposées ; validation en un clic, sans créer de rendez-vous | 14B | Livré (17 décembre 2026)                                                 |
| Tâche → créneau                  | Tâche avec durée estimée → SYLAS propose un créneau libre et l'écrit dans Apple Calendar                                                                                       | 2   | Livré (coupée par défaut ; proposition à valider)                        |

## Règles de synchronisation

- Lecture toutes les 10 minutes (Apple Calendar) et toutes les heures (Parasport Manager), ou « Synchroniser maintenant ».
- Un changement fait dans SYLAS est visible tout de suite et part vers iCloud en quelques secondes (boîte d'envoi, worker).
- Écritures conditionnelles (ETag) : en cas de conflit, la version d'Apple Calendar est affichée et Alex reçoit une notification. Sa modification n'est pas perdue : pendant 30 jours, la fiche de l'événement montre les deux versions côte à côte (titre, horaire, lieu, notes) et deux boutons, « Garder la version d'Apple Calendar » ou « Reprendre ma modification » (« Supprimer quand même » pour une suppression).
- Une série répétée se modifie dans SYLAS pour son titre, son lieu et ses notes ; son horaire (ou celui d'une seule occurrence) se change dans Apple Calendar. Depuis le 9 décembre 2026 ([évolution](../evolutions/2026-12-09-b-agenda-une-date-d-une-serie.md)), on y supprime au choix une seule date (EXDATE), cette date et les suivantes (UNTIL) ou toute la série ; la date est celle du bloc cliqué dans l'agenda, ou se choisit dans la liste des prochaines.
- Les événements sont conservés tels quels (alarmes, invités) : SYLAS ne réécrit que ce qu'il modifie.

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `event` (Événement).

## Catégories reliées à leurs modules (plan unique, étape 03)

- Casquette d'un rendez-vous : le choix d'Alex sur la fiche (« Casquette et personnes »), puis le calendrier (« Teuf » → Amis, « Ménage » → Foyer, aussi pour un calendrier nouvellement synchronisé), puis le cercle des invités connus. Quand plusieurs cercles conviennent, la fiche suggère chacun avec son motif. La synchronisation ne défait plus ces choix ; rien ne part vers Apple Calendar.
- Une fiche montre les personnes du carnet invitées ou reliées ; un rendez-vous se relie à une habitude et la coche le jour même.
- Un rendez-vous de Vacances, sur Aujourd'hui (fil et semaine), se lit et mène au séjour dans Vacances ; il se modifie dans l'agenda.
- Un jour férié, une fête ou un anniversaire calculé n'apparaît pas deux fois, ni en double d'un événement « journée entière » d'Apple.

## Liens avec les autres modules

Tâches (préparation, suivi, créneau « Planifiée dans »), CRM (participants), Voyages, Notes (comptes rendus), Sport (séances ; depuis le plan unique 42, une séance prévue est reliée à son rendez-vous par le même lien « Planifiée dans », montré dans le bloc « Séance » de la fiche ; le rendez-vous envoyé à Apple ne porte qu'un titre générique).

## Notes

Lot 16 — espace « Calendrier » des proches : Alex partage des calendriers entiers (Réglages › Proches, aucun par défaut) ; les proches qui ont l'espace en voient les événements des huit semaines à venir, en lecture seule (titre, moment, lieu, nom du calendrier ; jamais les notes ni les invités).

Limite connue : iCloud s'ouvre aux applications tierces par CalDAV avec un mot de passe d'application, qui exige la double authentification sur le compte Apple. Un TZID inconnu de la base des fuseaux (invitation Outlook) est lu à l'heure de Bruxelles.

## Contrat du module

Détail technique : [src/domains/calendar/README.md](../../src/domains/calendar/README.md).

- **Tables** (migration 0009) : `calendars`, `calendar_events`, `calendar_occurrences`, `calendar_outbox` ; `overlap_acceptances` (migration 0061, plan unique 15 : les paires de chevauchement gardées, sans titre) ; `overlap_suggestion_dismissals` (migration 0062, plan unique 16 : les propositions d'Aujourd'hui ignorées, sans titre).
- **Événements émis** : `item.created` / `item.updated` / `item.archived` (socle), `calendar.overlap_accepted`, `calendar.overlap_reactivated` (plan unique 15, sans contenu), `calendar.overlap_suggestion_dismissed` (plan unique 16, sans contenu), `calendar.change_queued`, `calendar.change_pushed`, `calendar.change_conflicted`, `calendar.change_failed`, `connector.sync_*` (runner).
- **Événements écoutés** : tous, pour réveiller l'envoi (LISTEN) ; aucun traitement selon le type.
- **Écrans** : `/agenda` (semaine, tâches à placer ; depuis le plan unique 13, un clic sur un rendez-vous ou sur « + Nouvel événement » ouvre une fenêtre sur place, à côté du bloc, en panneau bas sur téléphone), `/agenda/evenements/[id]`, Réglages › Agenda, widgets « Aujourd'hui » et « Semaine » du cockpit.
- **Routes** : `/api/calendar/events`, `/api/calendar/events/[id]` (GET pour la fenêtre, plan unique 13 ; PATCH aussi pour un déplacement à la souris, plan unique 14), `/api/agenda/chevauchements` (plan unique 15), `/api/agenda/chevauchements/proposition` (plan unique 16), `/api/calendars/[id]`, `/api/calendar/connect/icloud`, `/api/calendar/connect/pcm`, `/api/calendar/outbox/[id]/retry`.
- **Connecteurs** : `src/connectors/icloud-caldav.ts` (+ `caldav/remote.ts`), `src/connectors/pcm-calendar.ts`, `src/connectors/calendar-accounts.ts`.
- **Tests** : `tests/unit/calendar-ics.test.ts`, `tests/integration/calendar.integration.ts` (faux serveur), `tests/integration/caldav.integration.ts` (Radicale réel), parcours E2E « agenda ».
- **Recette** : [VERIFICATION-01.md](../recette/VERIFICATION-01.md).

## Tâches et événements, carnet commun (29 décembre 2026, demande d'Alex)

- Une tâche planifiée ne ressemble pas à un rendez-vous : bloc blanc en pointillés avec un rond, vert et titre barré quand elle est faite.
- Une tâche peut se poser pendant un rendez-vous, et deux tâches au même moment : côte à côte, sans alerte. Le créneau d'une tâche ne compte jamais dans les chevauchements à trancher ; deux rendez-vous qui se chevauchent restent signalés.
- Filtre « Tout · Événements · Tâches » au-dessus de la grille : il cache, rien n'est relu.
- **Une tâche, un seul endroit** : « À placer », un créneau, une période de flow ou un jour seul. La placer ailleurs la déplace (un créneau à venir au plus, jamais créneau et période à la fois). Remplace la règle du plan unique 03 qui limitait cela aux tâches du foyer.
- Carnet à deux onglets, avec recherche : « À placer » (tâches sans jour à venir) et « Dans l'agenda » (tâches placées à partir d'aujourd'hui, avec le jour et l'endroit). « Voir » ouvre le jour sur la tâche, entourée.
- La case d'une tâche se coche depuis son bloc ; une tâche « ce jour-là, sans heure » apparaît dans la ligne « Journée ».
- Liste de courses reliée (30 décembre 2026, [ADR 0080](../decisions/0080-listes-de-courses-par-magasin.md)) : la page d'un rendez-vous affiche les listes de courses qui lui sont reliées, ce qu'il reste à acheter, et un bouton « Ouvrir au magasin ». Rien n'est écrit dans le rendez-vous.

## Trajets et lieux (1er janvier 2027, demande d'Alex, [ADR 0085](../decisions/0085-trajets-et-lieux-dans-agenda.md))

- Onglet « Trajets et lieux » (`/agenda/trajets`). — **Livré (lot 1)**.
- Lieux fréquents : nom, genre (domicile, travail, salle, club, gare, magasin, famille et amis, autre), adresse facultative ; trente au plus ; deux lieux ne portent pas le même nom.
- Trajets mesurés sans geste : l'iPhone signale un départ ou une arrivée (`POST /api/capture/trajets`, jeton « Trajets », [pas à pas](../runbooks/raccourci-trajets.md)). Départ d'un lieu puis arrivée dans un autre, entre une minute et quatre heures : un trajet. Aucune position reçue.
- Durées apprises : médiane des douze derniers trajets, à partir de trois ; aller et retour séparés ; une ligne par moyen de transport (transports en commun, train, vélo, à pied, voiture), choisi par Alex sur le trajet.
- Trains de la SNCB : trajets habituels, prochains trains, gare de départ habituelle (venus de Voyages ; voir [voyages.md](voyages.md)).
- Itinéraires Google. — **Livré (lot 2, [ADR 0086](../decisions/0086-itineraires-google-avec-quota.md))** : Alex branche sa clé de l'API Routes avec un quota mensuel (300 proposé, 9 000 au plus) ; il demande l'estimation d'un trajet entre deux lieux qui ont une adresse, en transports en commun, à vélo, à pied ou en voiture (sans trafic en direct) ; l'estimation est gardée trente jours ; le compteur du mois est affiché ; au quota, plus aucun appel. [Pas à pas](../runbooks/itineraires-google.md).
- **Code** : `src/domains/calendar/places.ts`, `commute-format.ts`, `routes.ts` ; `src/connectors/google-routes.ts` ; actions `calendar.place.*`, `calendar.commute.*` ; routes `/api/agenda/lieux`, `/api/agenda/trajets/[id]`, `/api/agenda/itineraires` (+ `/estimer`), `/api/capture/trajets`.
- **Reste** : heure de départ dans l'Agenda et sur Aujourd'hui, liens avec Contacts, Sport, météo, voiture et coûts.
