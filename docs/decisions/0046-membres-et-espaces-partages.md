# 0046 — Membres invités et espaces partagés

- **Date** : 2026-12-15
- **Statut** : Acceptée ; entièrement en œuvre le 2026-12-16 (comptes des proches, invitations, règle des espaces, les cinq espaces partagés, seconde barrière dans la base — [LOT-16](../lots/LOT-16.md)). Complétée le même jour par deux espaces : Wishlist et Bucket list (voir « Ajout du 16 décembre »).
- **Lot** : 13 (décision), 16 (mise en œuvre)
- **Complète** : [0004](0004-elements-et-liens.md) et [0008](0008-authentification.md)

## Contexte

SYLAS n'accepte qu'un utilisateur (index `user_single_owner`). Alex veut ouvrir certains espaces à des proches (Masterplan 2.0, §9). Choix d'Alex du 15/12/2026 : cinq proches au plus, et cinq espaces — Maison (avec ses intégrations), Streameo, Calendrier (événements communs, en consultation), Vacances (organisation complète des voyages partagés) et Livres.

## Décision

- **Trois notions** : la personne (propriétaire, membre invité, agent), l'espace (l'espace privé d'Alex et les espaces partagés), le droit (lire, créer, modifier, supprimer, par module et au besoin par ressource).
- **Privé par défaut** : finances, mails, journal, santé, documents et mémoire n'entrent jamais dans un espace partagé. Le budget d'un voyage partagé a ses propres dépenses ; les transactions d'Alex restent privées.
- **Deux barrières** : la couche d'actions ([0045](0045-couche-d-actions.md)), puis Row-Level Security de PostgreSQL avec un rôle applicatif qui ne possède pas les tables.
- **Migration** : `user_single_owner` est remplacé dans la même migration par « un seul propriétaire » ; passkey et second facteur pour chaque membre ; accès par Tailscale (offre gratuite jusqu'à 6 utilisateurs).
- **Maison** : les proches pilotent les appareils ; serrures, alarme et portes motorisées restent en lecture seule ([0035](0035-maison-et-streameo.md)).

## Conséquences

- Les contextes (Perso, Tigerstorm…) restent des étiquettes, pas des frontières de sécurité.
- L'administrateur du serveur peut lire ce qui n'est pas chiffré champ par champ : la confidentialité entre membres n'en est pas une face à lui.
- Tests d'isolation négatifs sur chaque module.

## Mise en œuvre (partie 1)

- Le rôle (`owner`, `member`) est une colonne de `user`, fixée par un trigger : le premier compte est le propriétaire, les suivants des proches ; un rôle ne change pas ; cinq proches au plus. L'index `user_single_owner` ne porte plus que sur `role = 'owner'`.
- Un proche n'entre que par un lien d'invitation à usage unique (empreinte SHA-256 en base, 7 jours) ; l'inscription publique reste coupée.
- Les acteurs `member:<id>` entrent dans le journal d'audit et le journal d'événements.

## Mise en œuvre (partie 2)

- Une action de la couche d'actions déclare l'espace partagé auquel elle appartient et le niveau qu'elle demande. Sans déclaration, aucun proche ne peut l'appeler : le privé est le défaut, action par action.
- Les espaces d'un proche sont relus en base à chaque action, dans `runAction` : un accès retiré vaut tout de suite, et un principal forgé ne compte pas.
- Chaque espace lit ses données par un seul fichier qui choisit les colonnes visibles (`shared-library.ts` pour les Livres). La barrière de lecture est ce fichier, et depuis la partie 7, la base elle-même.

## Mise en œuvre (partie 3)

- « Événements communs » : un calendrier entier se partage, pas un événement à la fois. Alex garde un calendrier « Commun » dans Apple Calendar, et ce qu'il y met est vu de ses proches ; rien d'autre n'est partagé par défaut.

## Mise en œuvre (partie 4)

- La Maison d'un proche est plus étroite que celle d'Alex : lumières, prises, ventilateurs, chauffage, volets et lecteurs. Ni scène ni script (une scène peut toucher une serrure), et rien de ce qui dit si la maison est ouverte ou vide (serrures, alarme, portes, fenêtres, présence), même en lecture.
- Le geste d'un proche n'est pas encore une action : comme celui d'Alex, il appelle Home Assistant avant d'écrire. Sa route vérifie l'espace (relu en base) et le cœur repose la question à chaque geste (`memberRefusal`).

## Mise en œuvre (partie 5)

- Streameo se partage par profil : Alex relie un profil de Streameo à un proche, qui voit la reprise et l'historique de ce profil seulement, et peut en oublier une lecture.

## Mise en œuvre (partie 6)

- Les Vacances se partagent voyage par voyage, avec les proches qui en sont : un proche qui a l'espace ne voit que les voyages partagés avec lui. Il en voit l'itinéraire, la checklist et les photos, jamais le budget, les dépenses ni le carnet ; en écriture, il ajoute et coche ce qu'il y a à préparer.

## Mise en œuvre (partie 7)

- Le « rôle applicatif » est `sylas_member` : il ne possède aucune table, ne se connecte pas, et SYLAS le prend le temps d'une lecture (`SET LOCAL ROLE`, transaction en lecture seule, `withMemberScope`). Il ne lit que des colonnes accordées une à une, et Row-Level Security ne lui rend que les lignes de ses espaces. Les écritures d'un proche restent gardées par la couche d'actions et par le domaine.
- Le propriétaire des tables (SYLAS, pour Alex et le travail de fond) n'est pas soumis aux règles : rien ne change pour lui.
- Un rôle vit dans le serveur PostgreSQL, pas dans la base : le migrateur le crée s'il manque, les scripts de restauration aussi, avant `pg_restore`.

## Alternatives écartées

- **Une instance de SYLAS par proche** : multiplie les coûts et les mises à jour.
- **Retirer simplement `user_single_owner`** : ouvrirait tout à tout le monde.

## Ajout du 16 décembre : Wishlist et Bucket list

Demande d'Alex du 16/12/2026 au soir : partager aussi sa wishlist et sa bucket list, et qu'un proche puisse dire « déjà pris » sans qu'Alex le voie.

- **Wishlist** (lecture, ou lecture et écriture) : les envies qu'Alex n'a pas encore. En écriture, « Je l'offre » marque une envie prise. Les autres proches voient qu'elle est prise et par qui ; **Alex, jamais** : aucune page, route, requête ni notification d'Alex ne lit `wish_reservations`, et l'événement `member.wish_reserved` ne porte ni l'envie ni le proche. Une envie n'est prise qu'une fois ; seul celui qui l'a prise la rend.
- **Bucket list** (lecture seule, fixé par la base comme le Calendrier) : ce qu'Alex veut vivre, avec les détails repris de la Travel Bucket List de Notion.
- **Seconde barrière** : ces deux listes vivent dans `items` (titre, résumé, métadonnées). Plutôt que d'ouvrir ces colonnes au rôle `sylas_member` pour toutes les lignes, deux fonctions `SECURITY DEFINER` (`sylas_shared_wishlist()`, `sylas_shared_bucket()`, migration 0042) choisissent les lignes et les colonnes et vérifient l'espace du proche. Les tables `wishes`, `wish_reservations` et `bucket_details` restent fermées au rôle.
- Sept espaces au plus pour un proche ; le reste (finances, mails, journal, santé, documents, mémoire) ne change pas : privé.
