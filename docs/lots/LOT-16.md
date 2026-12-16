# Lot 16 — Proches et espaces partagés

- **Branche** : `lot-16-membres` (première partie)
- **Livré le** : 16 décembre 2026, pour recette
- **Décision** : [ADR 0046](../decisions/0046-membres-et-espaces-partages.md), sur la couche d'actions de l'[ADR 0045](../decisions/0045-couche-d-actions.md)
- **Pourquoi** : Alex veut ouvrir à cinq proches au plus la Maison, Streameo, le Calendrier, les Vacances et les Livres, sans rien ouvrir d'autre.

## Ce qui change pour Alex

**Réglages › Proches** : Alex invite un proche (prénom et espaces choisis). SYLAS crée un lien à usage unique, valable sept jours, montré **une seule fois**. Alex l'envoie lui-même (message, mail). Le proche ouvre le lien, crée son compte, puis ajoute une passkey et le second facteur : la même exigence que pour Alex. Alex voit ses proches, change leurs espaces, annule une invitation ou retire un accès. Chaque geste demande une connexion de moins de 10 minutes.

Dans cette première partie, un proche n'a encore **aucun contenu** : sa page « Mes espaces » liste ce qu'Alex lui a ouvert, marqué « bientôt ici ». Le contenu des espaces arrive dans les parties suivantes.

## Périmètre livré

| Fonction                                                                                                                            | Où                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Rôle d'un compte (`owner`, `member`) fixé par la base ; « un seul propriétaire » remplace « un seul compte » ; cinq proches au plus | `db/migrations/0036_proches.sql` (trigger `user_role_guard`)                                               |
| Espaces ouverts à chaque proche (lecture, ou lecture et écriture ; le Calendrier en lecture seule)                                  | table `member_spaces`                                                                                      |
| Invitations : jeton de 256 bits, seule son empreinte SHA-256 en base, usage unique, 7 jours, annulables                             | table `member_invitations`, `src/domains/members/members.ts`                                               |
| Actions `members.invite`, `members.invitation.revoke`, `members.spaces.set`, `members.remove`                                       | `src/actions/members.ts`                                                                                   |
| Routes d'Alex                                                                                                                       | `/api/proches/invitations`, `/api/proches/invitations/:id`, `/api/proches/:id`, `/api/proches/:id/espaces` |
| Création du compte d'un proche (seule porte : l'inscription publique reste coupée)                                                  | `/invitation/:jeton`, `POST /api/invitation`                                                               |
| Espace des proches : coquille sobre, page « Mes espaces », page Sécurité                                                            | `src/app/(proches)/`                                                                                       |
| Toute route et toute page d'Alex refusent un proche                                                                                 | `requireOwnerApi` (403 `FORBIDDEN`), `requireOwnerPage` (vers `/proches`)                                  |
| Le journal d'audit et le journal d'événements nomment le proche (`member:<id>`)                                                     | `src/lib/audit/audit.ts`, migration 0036                                                                   |

## Règles

- **Le rôle vient de la base, jamais de la demande.** Le premier compte est le propriétaire (écran d'installation) ; tous les suivants sont des proches, même si on demande « owner » en SQL direct. Un rôle ne change pas. Un sixième proche est refusé par la base, en plus de l'écran.
- **Places** : cinq, invitations en cours comprises. Une invitation annulée ou expirée libère sa place.
- **Lien** : il se réserve avant la création du compte (un double clic ne crée pas deux comptes) et se libère si la création échoue. Usé, annulé ou expiré, il répond « ne vaut plus » sans rien dire de plus. Dix essais par adresse en dix minutes.
- **Retirer l'accès** supprime le compte du proche, ses sessions, ses passkeys et ses espaces. Le journal d'audit et les événements restent.
- **Une IA ne gère jamais les accès** (`agents: "forbidden"`), un proche non plus, un jeton de Raccourci non plus.
- Les événements `member.*` ne portent ni prénom ni email.

## Tests

- Unitaires : `tests/unit/actions.test.ts` (les quatre actions : interdites à une IA, à un proche, à un jeton ; connexion récente).
- Intégration : `tests/integration/members.integration.ts` (lien à usage unique, libération, espaces, événements sans prénom, calendrier en lecture seule, annulation, expiration, cinq places, sixième compte refusé par la base, retrait en cascade) ; `security.integration.ts` (un seul propriétaire, rôle fixé par la base, rôle immuable).
- Bout en bout : `tests/e2e/lot-16.spec.ts` (Alex invite, le lien n'est montré qu'une fois ; le proche crée son compte, arrive sur sa page Sécurité, est renvoyé du cockpit, reçoit 403 des API d'Alex ; le lien ne sert plus ; Alex change ses espaces puis retire l'accès ; axe sur chaque page).

## Limites et suite

- **Contenu des espaces** (partie 2) : la règle commune `authorize` refuse encore tout à un proche. Elle lira `member_spaces` : chaque action d'un espace partagé dira à quel espace elle appartient.
- **Row-Level Security** (partie 3) : la seconde barrière de l'ADR 0046, avec un rôle applicatif qui ne possède pas les tables.
- **Tailscale** : un proche doit rejoindre le réseau d'Alex ([runbook](../runbooks/inviter-un-proche.md)). SYLAS n'envoie aucun mail : Alex transmet le lien lui-même.

## Deuxième partie : l'espace « Livres » et la règle des espaces

- **Branche** : `lot-16-espaces` — livrée le 16 décembre 2026, pour recette.
- **Ce qui change pour un proche** : « Mes espaces » ouvre **Livres**. Le proche parcourt la bibliothèque d'Alex et cherche par titre ou auteur. Il voit pour chaque livre « Disponible » ou « Déjà prêté ». Avec l'espace en écriture, **Demander ce livre** prévient Alex, et le proche peut retirer sa demande.
- **Ce qui change pour Alex** : une demande arrive dans Tâches, « à trier » : « Prêter « titre » à Camille », reliée au livre. Il prête avec l'écran des prêts, comme d'habitude. Cocher ou annuler la tâche clôt la demande, et un prêt du livre aussi.
- **Ce qu'un proche ne voit jamais** : les envies d'Alex, ses notes, sa note, son état de lecture, l'étagère, ni à qui un livre est prêté. La liste des colonnes est dans `src/domains/inventory/shared-library.ts`, seul chemin de lecture de l'espace.
- **La règle des espaces** (couche d'actions) :
  - une action déclare son espace et son niveau (`space: { id: "livres", level: "write" }`) ;
  - un proche n'appelle que ces actions, et seulement si Alex lui a ouvert l'espace au bon niveau (l'écriture comprend la lecture) ;
  - `runAction` relit ses espaces en base à chaque action : un accès retiré vaut tout de suite, et ce que la demande prétend ne compte pas ;
  - une IA n'agit jamais au nom d'un proche.
- **Portes** :
  - `memberAction` (`src/server/actions.ts`) pour une écriture ;
  - `requireMemberApi(request, espace, niveau)` pour une route ;
  - `requireMemberSpace(espace)` pour une page.
    Toutes vérifient aussi la sécurité complète du proche (passkey et second facteur).
- **Actions** : `library.borrow.request`, `library.borrow.cancel`. **Routes** : `GET /api/espaces/livres/:id/couverture`, `POST` et `DELETE /api/espaces/livres/:id/emprunt`.
- **Base** : migration 0037, table `member_book_requests` (retirer un proche efface ses demandes). Événements `member.book_requested` et `member.book_request_cancelled` (sans titre ni nom).
- **Tests** :
  - unitaires : la règle des espaces, aucune action non partagée ouverte à un proche ;
  - intégration : `shared-library.integration.ts`, sur ce qui est visible et caché, la demande, le refus, le retrait, le prêt, le principal forgé et l'espace refermé ;
  - bout en bout : `lot-16.spec.ts`, où le proche parcourt les Livres et demande un livre, la tâche naît chez Alex, les pages d'Alex restent fermées, et après le retrait la session du proche ne vaut plus rien.
- **Suite** : Calendrier (événements communs), Maison, Streameo, Vacances, puis Row-Level Security (partie finale).

## Troisième partie : l'espace « Calendrier »

- **Branche** : `lot-16-calendrier`, livrée le 16 décembre 2026 pour recette.
- **Ce qui change pour Alex** : le panneau **Calendrier commun** de Réglages › Proches liste ses calendriers. Rien n'est partagé par défaut. Un bouton « Privé / Partagé » par calendrier demande une connexion récente.
  - Astuce : créer un calendrier « Commun » dans Apple Calendar et le partager.
- **Ce qui change pour un proche** : « Mes espaces » › **Calendrier** montre les événements des calendriers partagés sur les huit semaines à venir, jour par jour, en lecture seule. Il voit le titre, l'heure (ou « Toute la journée »), le lieu et le nom du calendrier.
- **Ce qu'un proche ne voit jamais** :
  - les notes et les invités d'un événement ;
  - le reste de l'objet iCalendar ;
  - les événements annulés ;
  - les événements d'un calendrier qu'Alex n'a pas partagé.

  Toutes les lectures passent par `src/domains/calendar/shared-calendar.ts`.

- **Action** : `calendar.calendar.share`. Elle est interdite à toute IA et exige une connexion récente. Route : `PUT /api/calendars/:id/partage`.
- **Base** : la migration 0038 ajoute `calendars.shared_with_members` (faux par défaut). Événement `member.calendar_shared` ; audit `members.calendar_shared`.
- **Tests** :
  - unitaires : la politique du partage ;
  - intégration : `shared-calendar.integration.ts` (rien de partagé par défaut, refus à une IA et à un proche, calendrier non partagé invisible, notes jamais montrées, événement annulé, calendrier repris) ;
  - bout en bout : `lot-16.spec.ts` (Alex partage son agenda ; Camille voit l'événement commun et son lieu, jamais ses notes).
- **Suite** : Maison, Streameo et Vacances, puis Row-Level Security.

## Quatrième partie : l'espace « Maison »

- **Branche** : `lot-16-maison` (part de `lot-16-calendrier`), livrée le 16 décembre 2026, pour recette.
- **Ce qui change pour un proche** : « Mes espaces » › **Maison** montre les appareils pièce par pièce et la température. Avec l'espace en écriture, il pilote :
  - les lumières (luminosité comprise) ;
  - les prises ;
  - les ventilateurs ;
  - le chauffage (température, mode) ;
  - les volets ;
  - les lecteurs.
- **Ce qu'un proche ne voit ni ne pilote jamais** :
  - les serrures, l'alarme et les portes motorisées (garage, portail, porte) ;
  - les portes, fenêtres et capteurs de présence, même en lecture : ils disent si la maison est ouverte ou vide ;
  - les scènes et les scripts : une scène de Home Assistant peut toucher une serrure ;
  - les automatisations, l'aspirateur, les compteurs, les épingles d'Alex.

  La règle est dans `memberVisible` et `memberRefusal` (`src/domains/home/format.ts`). `runHomeService` la repose à chaque geste d'un proche (`source: "member"`) ; la lecture passe par `src/domains/home/shared-home.ts`.

- **Route** : `POST /api/espaces/maison/action`. Il faut l'espace « Maison » en écriture, relu en base, et la limite est de 30 gestes par minute et par proche. Comme le geste d'Alex, ce n'est pas encore une action de la couche d'actions : il appelle Home Assistant avant d'écrire (lot 17). L'événement `home.action` porte `source: "member"` et le proche comme acteur.
- **Tests** :
  - unitaires : la part confiée aux proches ;
  - intégration : `shared-home.integration.ts`, sur ce qui est visible, la lumière allumée au nom du proche, et les refus (scène, serrure, alarme, garage, capteur) sans aucun appel à Home Assistant ;
  - bout en bout : `lot-16.spec.ts`. Le proche allume une lampe ; ni la serrure, ni l'alarme, ni le garage, ni les scènes, ni les fenêtres n'apparaissent, et un geste sur la serrure répond 403.
- **Suite** : Streameo et Vacances, puis Row-Level Security.

## Cinquième partie : l'espace « Streameo »

- **Branche** : `lot-16-streameo` (part de `lot-16-maison`) — livrée le 16 décembre 2026, pour recette.
- **Ce qui change pour Alex** : Réglages › Proches a un panneau **Profils Streameo**. Pour chaque profil reçu de Streameo, Alex choisit « Personne (privé) » ou un proche. Le geste demande une connexion récente. Un profil n'a qu'un proche.
- **Ce qui change pour un proche** : « Mes espaces » › **Streameo** montre :
  - la reprise de **ses** profils (pourcentage vu, lien « Reprendre » vers Streameo) ;
  - ses 20 derniers visionnages ;
  - un lien vers Streameo.

  Avec l'espace en écriture, il peut **oublier** une de ses lectures.

- **Ce qu'un proche ne voit jamais** : les profils d'Alex et des autres proches, les chiffres de l'année, les trophées. Il n'oublie jamais une lecture qui n'est pas la sienne : elle répond « introuvable ».
- **Actions** :
  - `streameo.profile.assign`, pour Alex, interdite à toute IA, avec connexion récente ;
  - `streameo.watch.forget_mine`, espace « Streameo » en écriture.
- **Routes** : `PUT /api/streameo/profils/:id`, `DELETE /api/espaces/streameo/lectures/:id`.
- **Base** : migration 0039, `media_profiles.member_user_id`. Retirer le proche délie le profil sans effacer son historique.
- **Journal** : événement `member.streameo_profile_assigned`, audit `members.streameo_profile_assigned`.
- **Tests** :
  - unitaires : la politique des deux actions ;
  - intégration : `shared-streameo.integration.ts` (qui relie, ce que voit le proche, oublier la sienne mais pas celle d'Alex, retrait du proche) ;
  - bout en bout : `lot-16.spec.ts` (Alex relie le profil ; le proche voit sa reprise et l'oublie).
- **Suite** : Vacances, puis Row-Level Security.

## Sixième partie : l'espace « Vacances »

- **Branche** : `lot-16-vacances` (part de `lot-16-streameo`) — livrée le 16 décembre 2026, pour recette.
- **Ce qui change pour Alex** : Réglages › Proches a un panneau **Voyages partagés**. Il liste les voyages à venir, en cours ou en idée, plus ceux déjà partagés. Pour chacun, Alex coche les proches qui en sont, avec une connexion récente.
- **Ce qui change pour un proche** : « Mes espaces » › **Vacances** liste les voyages partagés avec lui. La fiche d'un voyage montre :
  - le titre, la destination et les dates ;
  - l'itinéraire, avec les notes des étapes ;
  - la checklist « À préparer » ;
  - les photos d'Immich, 60 au plus, favorites d'abord.

  Avec l'espace en écriture, il **ajoute une chose à préparer**, qui devient une tâche d'Alex reliée au voyage. Il **coche** aussi la checklist.

- **Ce qu'un proche ne voit jamais** : le budget, les dépenses, le carnet, ni un voyage qui ne lui est pas partagé, qui répond « introuvable ». Les photos passent par `GET /api/espaces/vacances/:id/photos/:assetId`, qui ne sert que les photos d'un voyage partagé avec lui. La lecture passe par `src/domains/travel/shared-trips.ts`.
- **Actions** :
  - `travel.trip.share` : Alex seul, interdite à toute IA, connexion récente ;
  - `travel.shared_checklist.add` et `travel.shared_checklist.toggle` : espace « Vacances » en écriture, et seulement sur un voyage partagé avec le proche et sur la checklist de ce voyage.
- **Routes** : `PUT /api/voyages/:id/proches`, `POST /api/espaces/vacances/:id/checklist`, `PATCH /api/espaces/vacances/:id/checklist/:taskId`.
- **Base** : migration 0040, table `trip_members`. Retirer le proche, ou supprimer le voyage, efface le partage. Événement `member.trip_shared` (nombre de proches) ; audit `members.trip_shared`.
- **Tests** :
  - unitaires : politique des trois actions ;
  - intégration : `shared-trips.integration.ts` (qui partage, ce que voit le proche, budget et carnet jamais visibles, photos d'un autre voyage refusées, ajouter et cocher au nom du proche, refus hors partage, partage repris, proche retiré) ;
  - bout en bout : `lot-16.spec.ts` (Alex partage un voyage ; le proche y voit l'étape, ajoute une chose à préparer et la coche).
- **Suite** : Row-Level Security, la dernière partie du lot.

## Septième partie : la seconde barrière dans la base (Row-Level Security)

- **Branche** : `lot-16-rls` (part de `lot-16-vacances`). Livrée le 16 décembre 2026, pour recette. Le lot 16 est complet.
- **Ce qui change** : rien à l'écran. Les pages et routes d'un proche lisent maintenant sous un rôle PostgreSQL à part, `sylas_member`. Ce rôle ne possède aucune table, ne se connecte pas et n'écrit rien. La base lui applique trois règles :
  - **des colonnes accordées une à une** (migration 0041) : jamais la note d'un livre ni à qui il est prêté, jamais le budget ni le carnet d'un voyage, jamais l'objet iCalendar d'un événement, ni le GPS d'une photo, ni le résumé d'un élément, ni les notes d'une tâche ;
  - **des lignes filtrées par Row-Level Security**, selon les espaces du proche : ses livres (pas les envies), les calendriers partagés, la part de la maison qui lui est confiée, ses profils Streameo, les voyages partagés avec lui et leur checklist ;
  - **aucune autre table** : santé, finances, mails, connecteurs, journaux et comptes répondent « permission refusée ».
- **Comment** : `withMemberScope(pool, userId, lecture)` (`src/lib/db/member-scope.ts`) ouvre une transaction en lecture seule, prend le rôle (`SET LOCAL ROLE`) et pose le proche (`sylas.member_id`). Le rôle disparaît à la fin de la transaction. En cas d'erreur, la connexion est détruite plutôt que rendue au pool.
- **Le rôle** vit dans le serveur PostgreSQL, pas dans une base. Le migrateur le crée s'il manque (`ensureMemberRole`) et l'accorde au rôle de SYLAS avec `SET` mais sans héritage. Les scripts de restauration le créent avant `pg_restore`, puisque le dump lui accorde des droits.
- **Ce qui reste au code** : les écritures d'un proche (demander un livre, cocher une checklist…). Elles passent par la couche d'actions, qui relit ses espaces en base. Elles sont aussi vérifiées dans le domaine : livre visible, voyage partagé, ligne de checklist. Les lectures du propriétaire et du travail de fond ne changent pas : le propriétaire des tables n'est pas soumis aux règles.
- **Les lectures d'espace choisissent leurs colonnes** : les Vacances et la Maison ont leurs propres requêtes, réduites à ce que la base accorde.
- **Tests** :
  - intégration : `member-scope.integration.ts`. Les lectures d'espace donnent le même résultat sous la barrière. Un proche sans espace ne voit rien. Les colonnes privées et les autres tables répondent 42501. Les lignes hors des espaces sont invisibles. Rien ne s'écrit. Le rôle ne se connecte pas et SYLAS n'hérite pas de ses droits.
  - bout en bout : tout `lot-16.spec.ts`, inchangé, passe sous la barrière.

## Huitième partie : Wishlist et Bucket list (16 décembre au soir)

- **Branche** : `lot-16-wishlist-bucket`. Demande d'Alex : partager aussi la bucket list, reprendre les données de Notion, et un « déjà pris » que les proches voient mais pas lui (sur la wishlist seulement).
- **Ce qui change pour un proche** :
  - **Wishlist** : les envies qu'Alex n'a pas encore, les plus fortes d'abord, avec la priorité, la catégorie, le prix, la description et le lien. En écriture, « Je l'offre » ; les autres proches voient « Déjà pris par Camille ». Celui qui l'a prise peut la rendre.
  - **Bucket list** (lecture seule) : à vivre (favoris en tête) puis déjà vécu, avec le statut et les étiquettes de Notion (continent, type, budget, saison, durée).
- **Ce qui change pour Alex** : deux espaces de plus dans Réglages › Proches. Sa wishlist ne dit jamais ce qui est pris. Sa bucket list montre les détails des destinations importées de Notion. Cocher une destination la passe à « vécue ».
- **Import Notion** : `npm run import:notion -- --bucket-list <base « Destinations »>`, essai puis `--appliquer` ([runbook](../runbooks/importer-depuis-notion.md)). La wishlist s'importait déjà depuis le lot 8 (`--wishlist`, priorités « Alex très heureux »…).
- **Actions** : `wishlist.reserve`, `wishlist.release` (espace « Wishlist » en écriture, interdites à toute IA). **Route** : `POST` et `DELETE /api/espaces/wishlist/:id/pris`.
- **Base** : migration 0042. Deux espaces de plus (la bucket list en lecture seule par la base), table `wish_reservations` (une envie, un proche ; retirer le proche ou l'envie l'efface), table `bucket_details`, fonctions `sylas_shared_wishlist()` et `sylas_shared_bucket()` pour le rôle des proches ([ADR 0046](../decisions/0046-membres-et-espaces-partages.md), ajout du 16 décembre).
- **Tests** :
  - unitaires : `bucket-format.test.ts` (statuts et options de Notion, étiquettes) ; `actions.test.ts` (les deux actions, seules ouvertes avec les autres actions d'espace) ;
  - intégration : `shared-wishlist-bucket.integration.ts` (ce que voit un proche, « Je l'offre » visible des autres et jamais d'Alex ni dans le journal, une seule prise, lecture seule refusée, principal forgé, rendre, tables fermées au rôle, import sans doublon, « Visited » coché, coche suivie, bucket list sans l'espace, écriture refusée par la base) ;
  - bout en bout : `lot-16.spec.ts` (Alex ouvre les deux espaces, Camille offre une envie et lit la bucket list, la wishlist d'Alex n'en dit rien).
