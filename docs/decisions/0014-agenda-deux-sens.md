# 0014 — Agenda synchronisé dans les deux sens avec Apple Calendar

- **Date** : 2026-11-01
- **Statut** : Acceptée
- **Lot** : 01

## Contexte

Le plan directeur veut que SYLAS **prolonge** Apple Calendar, pas qu'il le remplace : Alex continue d'utiliser le calendrier de son iPhone, et SYLAS ajoute couleurs par contexte, tâches liées et créneaux. Au démarrage du lot, Alex a choisi l'écriture « dans les deux sens, partout » : ajouter, modifier et supprimer depuis SYLAS, dans tous ses calendriers iCloud, toujours sur son action.

Le risque principal : écraser une modification faite sur l'iPhone, ou en perdre une faite dans SYLAS, quand les deux côtés changent le même événement. iCloud parle CalDAV (RFC 4791) avec un mot de passe d'application ; chaque objet a un ETag, chaque calendrier un ctag.

## Décision

- **Copie locale** : SYLAS garde chaque objet iCalendar **tel quel** (`calendar_events.ics`) et n'en modifie que les champs qu'il gère (titre, lieu, notes, début, fin). Alarmes, invités et propriétés inconnues font l'aller-retour intacts.
- **Lecture** (`pullCalendars`, dans la transaction du runner) : un calendrier dont le ctag n'a pas changé n'est pas relu ; sinon la liste (adresse, ETag) est comparée à la copie, seuls les objets changés sont relus (calendar-multiget), les disparus sont archivés. Un événement qui attend l'envoi d'un changement local n'est pas remplacé.
- **Écriture** : un changement fait dans SYLAS est visible tout de suite (`sync_state` = `pending_*`) et part dans une **boîte d'envoi** (`calendar_outbox`), une opération en attente par événement (les modifications successives se fusionnent). Le worker l'envoie toutes les 30 secondes et dès qu'un événement du journal arrive.
- **Écritures conditionnelles** : création avec `If-None-Match: *`, modification et suppression avec `If-Match: <ETag connu>`. Une réponse 412 déclenche une relecture :
  - si le serveur a déjà exactement notre version (réponse perdue lors d'un essai précédent), l'envoi est considéré comme fait ;
  - sinon **la version d'Apple Calendar gagne**, le changement de SYLAS est mis de côté (`conflict`) et Alex reçoit une notification qui le dit.
- 403 : le calendrier passe en lecture seule dans SYLAS ; 404 : l'événement a été supprimé ailleurs. Les erreurs réseau sont réessayées (1, 2, 4… jusqu'à 60 minutes), puis l'envoi passe « en échec » après 10 essais et attend un « Réessayer ».
- **Séries récurrentes** : SYLAS modifie le titre, le lieu et les notes d'une série et peut la supprimer entière ; changer l'horaire d'une série ou d'une seule occurrence se fait dans Apple Calendar (les exceptions dépendent des dates d'origine).
- Le cadre des connecteurs ([ADR 0006](0006-connecteurs.md)) gagne une étape facultative `push`, lancée par le worker **sous le même verrou** que la lecture : jamais d'envoi et de lecture simultanés pour un même compte ; les changements partent avant chaque lecture.
- Le module Agenda parle à une **interface** (`CalendarRemote`) ; l'adaptateur CalDAV (bibliothèque tsdav) est testé contre un vrai serveur CalDAV libre (Radicale) en CI, la logique de synchronisation contre un faux serveur en mémoire.

## Conséquences

- Aucune modification de l'iPhone n'est écrasée en silence ; dans le pire cas (les deux côtés ont changé), c'est la modification de SYLAS qui est perdue, et Alex le sait.
- La copie locale permet un agenda rapide, les liens tâches ↔ événements, la recherche ⌘K et les modèles de préparation sans interroger iCloud.
- Les occurrences des séries sont calculées sur une fenêtre glissante (−90 à +400 jours), prolongée chaque jour par le worker.
- Le même code sert à tout serveur CalDAV (Fastmail, Nextcloud…) en changeant l'adresse du serveur.

## Alternatives écartées

- **Lecture seule** (SYLAS lit, Alex modifie sur l'iPhone) : plus simple, mais ne permet ni « glisser une tâche dans un créneau » ni de corriger un événement depuis le grand écran.
- **SYLAS gagne toujours** (écriture sans If-Match) : écraserait les changements faits sur l'iPhone entre deux synchronisations.
- **Demander à Alex de choisir à chaque conflit** : interface lourde pour un cas rare ; la notification + la version d'Apple Calendar conservée suffisent.

## Mise à jour du 9 décembre 2026

La version d'Apple Calendar reste celle qui s'affiche, sans rien demander. Mais perdre la modification faite dans SYLAS s'est révélé trop cher : elle est gardée dans la boîte d'envoi, et la fiche de l'événement propose pendant 30 jours de la reprendre ([évolution](../evolutions/2026-12-09-e-agenda-conflit.md)). Reprendre réapplique le titre, le lieu, les notes et l'horaire (sauf pour une série) **sur** la version d'Apple Calendar, puis renvoie le tout avec une nouvelle écriture conditionnelle : les alarmes et invités ajoutés sur l'iPhone sont gardés.

- **Collection sync (sync-token)** : plus économe, mais support inégal selon les serveurs ; la comparaison ctag + ETag marche partout et reste légère pour quelques milliers d'événements.
