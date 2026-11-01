# Lot 00 — Socle et sécurité

- **Branche** : `lot-00-socle`
- **Livré le** : 31 octobre 2026, pour recette
- **Module** : Socle et sécurité (difficulté 4/5, urgence 5/5) + automatisation « Santé du système »
- **Plan directeur** : « Connexion par passkey + MFA, contextes, liens universels entre éléments, journal d'événements, recherche globale ⌘K, notifications, centre des connecteurs, sauvegardes » ; données : PostgreSQL, Tailscale, NAS.

## Périmètre livré

| Fonction                                                                    | Où dans le code                                                                           | Où dans l'interface                   |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------- |
| Installation unique du compte                                               | `src/lib/auth/owner.ts`, `src/app/api/installation`                                       | `/installation`                       |
| Passkey + TOTP + codes de récupération, sessions courtes, connexion récente | `src/lib/auth/config.ts`, `src/server/session.ts`                                         | `/connexion`, Réglages › Sécurité     |
| Alerte « nouvel appareil », accès d'urgence                                 | `src/lib/auth/sign-in-alerts.ts`, `src/lib/auth/recovery.ts`, `scripts/owner-recovery.ts` | Notifications ; console du NAS        |
| Contextes                                                                   | `src/lib/contexts`, migration 0003                                                        | Réglages › Contextes                  |
| Éléments universels et liens                                                | `src/lib/items`, migration 0003                                                           | Fiche d'un élément (`/elements/[id]`) |
| Journal d'événements                                                        | `src/lib/events`, migration 0004                                                          | Journal                               |
| Journal d'audit (ajout seul)                                                | `src/lib/audit`, migration 0004                                                           | Journal › Audit                       |
| Recherche globale ⌘K                                                        | `src/lib/search`, `src/components/shell/command-palette.tsx`                              | ⌘K / Ctrl+K partout                   |
| Notifications + push (PWA)                                                  | `src/lib/notifications`, `public/sw.js`, migration 0005                                   | Cockpit, Réglages › Notifications     |
| Centre des connecteurs (cadre)                                              | `src/connectors`, migration 0006                                                          | Connecteurs                           |
| Interrupteurs des modules                                                   | `src/lib/modules`, migration 0007                                                         | Réglages › Modules                    |
| Santé du système                                                            | `src/lib/system/health.ts`, `scripts/worker.ts`                                           | Cockpit › Système, alertes push       |
| Chiffrement des champs sensibles                                            | `src/lib/crypto/field-encryption.ts`                                                      | —                                     |
| Sauvegardes + test de restauration                                          | `deploy/backup`                                                                           | Cockpit › Système                     |
| Déploiement NAS                                                             | `Dockerfile`, `deploy/compose.yaml`, `deploy/Caddyfile`                                   | —                                     |
| Cockpit v0 (données réelles du socle uniquement)                            | `src/app/(owner)/page.tsx`                                                                | `/`                                   |

## Décisions prises dans ce lot

ADR 0001 à 0013 ([docs/decisions](../decisions/README.md)). Les plus structurantes : cœur indépendant de Next.js (0002), éléments universels et liens (0004), journal d'événements sans trou (0005), propriétaire unique avec passkey + TOTP (0008), accès uniquement par Tailscale (0009), sauvegardes avec test de restauration automatique (0010).

## Modèle de données

Sept migrations (`db/migrations/0001` à `0007`), décrites table par table dans [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-00). Contextes de départ : Perso, Tigerstorm, Powerchair Manager, Prêt, Volte, Homestead, Santé.

## Ce qui n'est volontairement pas dans ce lot

- **Aucun connecteur réel** : le cadre est livré et testé avec un faux connecteur ; Apple Calendar (iCloud CalDAV) arrive au lot 1.
- **Pas de création d'éléments depuis l'interface** : les éléments viendront des modules (tâches, agenda…). Le lot 00 les montre, les relie et les cherche (données de démonstration en développement).
- **Import des « Areas » Notion** vers les contextes : fait à la main pendant la recette (Réglages › Contextes), le plan ne prévoyant que quelques contextes.
- **Export complet** (JSON, Markdown, ICS, CSV) : prévu, en zone sensible (connexion récente) ; à planifier en évolution ou au lot 1.
- **Thème clair, version iPhone de la maquette, voix et orbe animée par la voix** : lots 1 et 2.
- **Serveur MCP** : dossier `mcp/` réservé (lot 2).

## Limites connues

- Node.js 22 arrive en fin de vie en avril 2027 : passage à la LTS suivante à planifier ([evolutions](../evolutions/README.md)).
- Les vraies passkeys (Face ID) ne sont testées qu'en recette ; les tests automatiques utilisent l'authentificateur virtuel de Chrome.
- Une transaction longue (synchronisation de connecteur, 5 minutes au plus) retarde d'autant la lecture du journal d'événements.
- Les images Docker de SYLAS sont construites sur le NAS (quelques minutes) ; pas de registre d'images.
- Le contrôle d'espace disque mesure le volume monté dans le worker (`SYLAS_DATA_PATH`), pas l'ensemble du NAS.

## Recette

Liste complète : [VERIFICATION-00.md](../recette/VERIFICATION-00.md).
