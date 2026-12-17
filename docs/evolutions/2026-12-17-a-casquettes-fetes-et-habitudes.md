# 2026-12-17 — A — Casquettes, fêtes et habitudes

Demandes d'Alex du 17 décembre : ses couleurs d'Apple Calendar, Perso trié plus finement, les fêtes et jours fériés, les habitudes dans la santé et reliées à l'agenda, un calendrier « foyer ».

## Ce qui a changé

- **Couleurs** : Santé rose (`#DB2777`), Sport gris (`#6B7280`, nouvelle casquette), Tigerstorm orange vif (`#F97316`), Perso indigo (`#4F46E5`, puisque le rose va à la santé). Une couleur déjà changée par Alex reste la sienne.
- **Sous-casquettes** (`contexts.parent_id`, un seul niveau, vérifié par la base) : Perso → Couple, Famille, Amis, Vacances. **Foyer** est une casquette à part. Le filtre d'Aujourd'hui et la liste des tâches comprennent les sous-casquettes de la casquette choisie ; Réglages › Contextes a une colonne « Rangée sous ».
- **Calendriers** : « Teuf » va dans Amis, « Ménage » dans Foyer, et de même pour les noms évidents (Famille, Couple, Vacances, Sport, Santé), seulement s'ils n'avaient pas de casquette ou « Perso ».
- **Rendez-vous perso rangés par cercle** : règle `casquettes-perso`, d'après les étiquettes du carnet (partenaire, famille, ami).
- **Jours spéciaux** dans la semaine de l'agenda : les dix jours fériés belges, les fêtes religieuses et courantes, et les anniversaires du carnet ; calculés, jamais envoyés vers Apple Calendar.
- **Habitudes** : six habitudes créées avec leur coche automatique (voir le [cahier du journal](../cahier-des-charges/journal.md)), montrées aussi dans la Santé ; un rendez-vous « Méditation », « Running », « Basic-Fit »… coche son habitude depuis le fil d'Aujourd'hui.

## Choix et limites

- Sport et Santé sont deux casquettes liées, pas une mère et sa fille (choix d'Alex) : le lien passe par les habitudes et par la Santé qui montre le sport.
- Strava ne coche pas « Course 20 min » : son accord d'API interdit de garder ses données ; la séance arrive par Apple Santé.
- Un rendez-vous n'est rangé par cercle qu'une fois : remis dans Perso par Alex, il y reste.

## Tests

- Unitaires (`casquettes-et-jours.test.ts`) : Pâques et les fêtes mobiles, fêtes des mères et des pères, jours fériés, intervalle sur deux années ; famille de casquettes ; rangement par invité ou par prénom, refus quand deux cercles conviennent ; habitude reliée à un rendez-vous et ses synonymes.
- Intégration (`casquettes.integration.ts`) : migration (couleurs, sous-casquettes, habitudes), un seul niveau avec sa raison, filtre Perso, rendez-vous rangé une seule fois.
- Bout en bout (`socle.spec.ts`) : jours spéciaux dans la semaine, « Rangée sous » dans Réglages › Contextes.
