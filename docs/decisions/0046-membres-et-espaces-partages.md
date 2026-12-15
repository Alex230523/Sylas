# 0046 — Membres invités et espaces partagés

- **Date** : 2026-12-15
- **Statut** : Acceptée (mise en œuvre au lot 16)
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

## Alternatives écartées

- **Une instance de SYLAS par proche** : multiplie les coûts et les mises à jour.
- **Retirer simplement `user_single_owner`** : ouvrirait tout à tout le monde.
