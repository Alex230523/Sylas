# Recette du lot 16 — Proches et espaces partagés

## 1. Première partie : comptes des proches

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                              | Commande                   | Résultat                                                                                 |
| ------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------- |
| Lint, mise en forme, types, unitaires | `npm run check`            | Vert, 495 tests (1 nouveau : politique des actions `members.*`)                          |
| Intégration                           | `npm run test:integration` | Vert, 434 tests (5 nouveaux : `members.integration.ts` ; `security.integration.ts` revu) |
| Bout en bout                          | `npm run test:e2e`         | Vert, 95 parcours (3 nouveaux : `lot-16.spec.ts`)                                        |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Réglages › Proches : SYLAS demande Face ID si la connexion date de plus de 10 minutes.
- [ ] Inviter un proche de test (ton second appareil, par exemple) avec la Maison : le lien s'affiche une fois, puis disparaît après « J'ai envoyé le lien ».
- [ ] Suivre le [runbook](../runbooks/inviter-un-proche.md) : le proche rejoint Tailscale, ouvre le lien, crée son compte, ajoute sa passkey et le second facteur, voit « Mes espaces ».
- [ ] Depuis le compte du proche, ouvrir l'adresse du cockpit : il revient sur ses espaces.
- [ ] Rouvrir le lien : « ne vaut plus ».
- [ ] Retirer l'accès : le proche est déconnecté et ne peut plus entrer.
- [ ] Réglages › Sécurité › journal d'audit : « membres invités », « compte de proche créé », « accès retiré ».

Signature : ☐ Alex, le ……

## 2. Deuxième partie : l'espace « Livres »

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                              | Commande                   | Résultat                                                              |
| ------------------------------------- | -------------------------- | --------------------------------------------------------------------- |
| Lint, mise en forme, types, unitaires | `npm run check`            | Vert, 496 tests (1 nouveau : la règle des espaces)                    |
| Intégration                           | `npm run test:integration` | Vert, 439 tests (5 nouveaux : `shared-library.integration.ts`)        |
| Bout en bout                          | `npm run test:e2e`         | Vert, 97 parcours (le proche parcourt les Livres et demande un livre) |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Réglages › Proches : ouvrir les Livres en écriture à ton proche de test.
- [ ] Depuis son compte : « Mes espaces » › Livres. Tes livres sont là, sans tes envies, sans tes notes, sans le nom de qui a un livre prêté.
- [ ] « Demander ce livre » : la tâche « Prêter « … » à … » arrive dans Tâches › À trier.
- [ ] « Retirer ma demande » : la tâche passe à « annulée ».
- [ ] Repasser les Livres en lecture : le bouton disparaît chez le proche.

Signature : ☐ Alex, le ……

## 3. Troisième partie : l'espace « Calendrier »

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                              | Commande                   | Résultat                                                           |
| ------------------------------------- | -------------------------- | ------------------------------------------------------------------ |
| Lint, mise en forme, types, unitaires | `npm run check`            | Vert, 496 tests (politique du partage d'un calendrier ajoutée)     |
| Intégration                           | `npm run test:integration` | Vert, 443 tests (4 nouveaux : `shared-calendar.integration.ts`)    |
| Bout en bout                          | `npm run test:e2e`         | Vert, 97 parcours (Alex partage son agenda, le proche le consulte) |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Créer un calendrier « Commun » dans Apple Calendar, y mettre un événement avec une note.
- [ ] Réglages › Proches › Calendrier commun : « Commun » est « Privé » ; le passer à « Partagé » (Face ID si la connexion date).
- [ ] Depuis le compte du proche : « Mes espaces » › Calendrier montre l'événement, son heure et son lieu, pas la note.
- [ ] Un événement d'un autre calendrier n'y est pas.
- [ ] Repasser « Commun » à « Privé » : le Calendrier du proche se vide.

Signature : ☐ Alex, le ……

## 4. Quatrième partie : l'espace « Maison »

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                              | Commande                   | Résultat                                                                |
| ------------------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| Lint, mise en forme, types, unitaires | `npm run check`            | Vert, 499 tests (3 nouveaux : la part de la maison confiée aux proches) |
| Intégration                           | `npm run test:integration` | Vert, 446 tests (3 nouveaux : `shared-home.integration.ts`)             |
| Bout en bout                          | `npm run test:e2e`         | Vert, 97 parcours (le proche allume une lampe ; la serrure répond 403)  |

### À vérifier par Alex (après `mettre-a-jour.sh`, Home Assistant branché)

- [ ] Depuis le compte du proche (Maison en écriture) : « Mes espaces » › Maison montre tes pièces, lumières, chauffage, volets et la température.
- [ ] Ni serrure, ni alarme, ni garage, ni fenêtre, ni capteur de mouvement, ni scène.
- [ ] Allumer une lampe : elle s'allume, et Home Assistant le montre.
- [ ] Repasser la Maison en lecture : les boutons disparaissent, l'état reste.

Signature : ☐ Alex, le ……

## 5. Cinquième partie : l'espace « Streameo »

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                              | Commande                   | Résultat                                                               |
| ------------------------------------- | -------------------------- | ---------------------------------------------------------------------- |
| Lint, mise en forme, types, unitaires | `npm run check`            | Vert, 499 tests (politique des actions Streameo ajoutée)               |
| Intégration                           | `npm run test:integration` | Vert, 450 tests (4 nouveaux : `shared-streameo.integration.ts`)        |
| Bout en bout                          | `npm run test:e2e`         | Vert, 97 parcours (Alex relie un profil ; le proche reprend et oublie) |

### À vérifier par Alex (après `mettre-a-jour.sh`, Streameo relié)

- [ ] Créer dans Streameo un profil pour ton proche de test, y lancer une vidéo.
- [ ] Réglages › Proches › Profils Streameo : relier ce profil au proche.
- [ ] Depuis son compte : « Mes espaces » › Streameo montre sa reprise (avec « Reprendre ») et pas tes lectures.
- [ ] « Oublier » une lecture : elle disparaît de sa reprise, les tiennes restent.

Signature : ☐ Alex, le ……

## 6. Sixième partie : l'espace « Vacances »

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                              | Commande                   | Résultat                                                               |
| ------------------------------------- | -------------------------- | ---------------------------------------------------------------------- |
| Lint, mise en forme, types, unitaires | `npm run check`            | Vert, 499 tests (politique des actions Vacances ajoutée)               |
| Intégration                           | `npm run test:integration` | Vert, 455 tests (5 nouveaux : `shared-trips.integration.ts`)           |
| Bout en bout                          | `npm run test:e2e`         | Vert, 97 parcours (Alex partage un voyage ; le proche ajoute et coche) |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Réglages › Proches › Voyages partagés : cocher ton proche de test pour un voyage, « Enregistrer ».
- [ ] Depuis son compte : « Mes espaces » › Vacances montre ce voyage, pas les autres ; l'itinéraire, la checklist et les photos sont là ; ni le budget ni le carnet.
- [ ] Ajouter « Réserver le train » : la tâche arrive chez toi, reliée au voyage.
- [ ] La cocher chez le proche : elle est faite chez toi aussi.
- [ ] Décocher le proche : le voyage disparaît de son espace.

Signature : ☐ Alex, le ……

## 7. Septième partie : la seconde barrière dans la base

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                              | Commande                                         | Résultat                                                          |
| ------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------- |
| Lint, mise en forme, types, unitaires | `npm run check`                                  | Vert, 499 tests                                                   |
| Intégration                           | `npm run test:integration`                       | Vert, 462 tests (7 nouveaux : `member-scope.integration.ts`)      |
| Bout en bout                          | `npm run test:e2e`                               | Vert, 97 parcours (tout l'espace des proches lu sous la barrière) |
| Restauration                          | CI « Images Docker, sauvegarde et restauration » | Vert : le rôle des proches est recréé avant `pg_restore`          |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Le journal du service `migrate` ne signale aucun « droits insuffisants » pour `sylas_member`.
- [ ] Depuis le compte du proche de test, chaque espace s'ouvre comme avant.

Signature : ☐ Alex, le ……
