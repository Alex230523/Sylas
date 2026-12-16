# Recette du lot 16 — Proches et espaces partagés

## 1. Première partie : comptes des proches

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                              | Commande                   | Résultat                                                                                 |
| ------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------- |
| Lint, mise en forme, types, unitaires | `npm run check`            | Vert, 494 tests (1 nouveau : politique des actions `members.*`)                          |
| Intégration                           | `npm run test:integration` | Vert, 432 tests (5 nouveaux : `members.integration.ts` ; `security.integration.ts` revu) |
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
