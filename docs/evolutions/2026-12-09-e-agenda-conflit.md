# 2026-12-09 — E — Agenda : un conflit ne perd plus la modification de SYLAS

Décision : [ADR 0014](../decisions/0014-agenda-deux-sens.md) (mise à jour du 9 décembre 2026). Corrige une limite du [lot 1](../lots/LOT-01.md).

## Périmètre

Quand le même événement est modifié dans SYLAS et sur l'iPhone avant l'envoi, iCloud refuse l'écriture conditionnelle (412). La version d'Apple Calendar gagnait et la modification faite dans SYLAS était perdue. Elle est maintenant gardée, et Alex choisit.

## Ce qui a changé

- **Cœur** (`src/domains/calendar/events.ts`) : `eventConflict` lit le dernier conflit de moins de 30 jours d'un événement (sa version et celle d'Apple Calendar) ; `resolveConflict` le tranche.
  - « Garder la version d'Apple Calendar » : la ligne de la boîte d'envoi est close, rien ne part.
  - « Reprendre ma modification » : titre, lieu, notes et horaire (sauf série) sont réappliqués sur la version d'Apple Calendar, qui garde ses alarmes et invités, puis renvoyés avec un nouvel ETag.
  - « Supprimer quand même » pour une suppression refusée.
- **Route** : `POST /api/calendar/events/[id]/conflit` (`{ conflictId, choice }`).
- **Interface** : la fiche de l'événement montre un bloc « Conflit avec Apple Calendar », un tableau des deux versions avec les lignes différentes surlignées (et annoncées « différent » aux lecteurs d'écran), et deux boutons.
- **Notification** : elle dit que la modification attend sur la fiche de l'événement.
- **Audit** : nouvelle action `calendar.conflict_resolved { choice, operation }`.

Pas de migration : le conflit vit déjà dans `calendar_outbox` (statut `conflict`, ICS de la modification).

## Tests

- Intégration (`calendar.integration.ts`) : un conflit repris renvoie bien le nouveau titre au serveur ; un second conflit gardé côté Apple ne renvoie rien ; l'audit est écrit.
- Bout en bout (`socle.spec.ts`) : le bloc montre les deux titres, passe axe, et disparaît après « Garder la version d'Apple Calendar ».

## Reste à faire

- Un conflit sur une **création** (événement déjà présent côté serveur) reste traité comme avant.
