# `src/app` — pages et routes API (Next.js 16, App Router)

Les écrans et les points d'entrée HTTP. **Minces** : ils vérifient la session, valident l'entrée, appellent le cœur (`src/lib`, `src/domains`) et affichent ou répondent. Lire `node_modules/next/dist/docs/` avant de toucher à une API de Next.js : la version 16 diffère beaucoup des précédentes (voir [AGENTS.md](../../AGENTS.md)).

## Organisation

| Chemin                                                                      | Contenu                                                                                                                                                             |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layout.tsx`, `globals.css`, `fonts.ts`                                     | Document HTML, design system HUD, polices servies localement                                                                                                        |
| `manifest.ts`                                                               | Manifeste PWA (installation sur l'écran d'accueil de l'iPhone)                                                                                                      |
| `(public)/`                                                                 | Pages sans session : `/connexion`, `/installation`                                                                                                                  |
| `(owner)/`                                                                  | Pages privées, avec la coquille du cockpit (en-tête, ⌘K, navigation)                                                                                                |
| `(owner)/page.tsx`                                                          | Cockpit (aujourd'hui, priorités, capture, semaine, puis widgets du socle)                                                                                           |
| `(owner)/taches`                                                            | Tâches (vues), fiche d'une tâche, projets (lot 1)                                                                                                                   |
| `(owner)/agenda`                                                            | Semaine (glisser une tâche), fiche d'un événement (lot 1)                                                                                                           |
| `(owner)/mails`                                                             | Boîte unifiée (vues, comptes, recherche, colis), fiche d'un mail, digest (lot 2)                                                                                    |
| `(owner)/assistant`                                                         | Chat avec SYLAS et propositions, textes de SYLAS (lot 2)                                                                                                            |
| `(owner)/automatisations`                                                   | Centre d'automatisations (lot 2)                                                                                                                                    |
| `(owner)/hub`                                                               | Méga hub : applications, indicateurs, tâches et demandes, point hebdo, GitHub (lot 2)                                                                               |
| `(owner)/contacts`, `(owner)/sante`, `(owner)/courses`, `(owner)/documents` | CRM, santé (zone protégée), liste de courses, documents (lot 3)                                                                                                     |
| `(owner)/finances`                                                          | Finances : à classer, patrimoine, budgets ; transactions et fiche ; revue du mois (lot 4)                                                                           |
| `(owner)/journal`                                                           | Journal d'événements et journal d'audit                                                                                                                             |
| `(owner)/connecteurs`                                                       | Centre des connecteurs                                                                                                                                              |
| `(owner)/elements/[id]`                                                     | Fiche d'un élément et ses liens                                                                                                                                     |
| `(owner)/reglages/*`                                                        | Sécurité, contextes, modules, notifications ; agenda, tâches, Raccourcis iOS (lot 1) ; mails, IA, méga hub (lot 2) ; contacts, documents (lot 3) ; finances (lot 4) |
| `api/`                                                                      | Routes API (liste dans [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#parcours-dune-requête))                                                                    |

Les groupes `(public)` et `(owner)` n'apparaissent pas dans les adresses.

## Règles

- Chaque page privée appelle `requireOwnerPage()` **elle-même** (la mise en page n'est pas une barrière). Seule la page Sécurité accepte une sécurité incomplète.
- Toutes les pages et routes sont dynamiques (`export const dynamic = "force-dynamic"` là où Next.js pourrait pré-rendre) : données personnelles et CSP à nonce par requête.
- Les routes qui modifient quelque chose appellent `assertSameOrigin`. Exceptions : `api/capture` et `api/assistant/siri`, appelées par un Raccourci iOS (pas de navigateur), protégées par un jeton à portée ([ADR 0015](../../docs/decisions/0015-jetons-de-capture.md)) ; `api/mail/oauth/retour` est un GET (retour de Google ou Microsoft) protégé par la session et un `state` à usage unique.
- Saisir des identifiants d'accès (iCloud, lien PCM, clé Claude, application OAuth, clé d'une application du méga hub, jeton GitHub), brancher ou débrancher une boîte mail ou créer un jeton exige une connexion récente (`requireOwnerApi(request, { recentAuth: true })`).
- Une route qui appelle Claude reste mince : la passerelle (`src/ai/gateway.ts`) est appelée par le cœur, jamais par la route.
- Adresses en français (`/reglages/securite`), code en anglais.
- Un `h1` par page.
