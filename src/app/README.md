# `src/app` — pages et routes API (Next.js 16, App Router)

Les écrans et les points d'entrée HTTP. **Minces** : ils vérifient la session, valident l'entrée, appellent le cœur (`src/lib`, `src/domains`) et affichent ou répondent. Lire `node_modules/next/dist/docs/` avant de toucher à une API de Next.js : la version 16 diffère beaucoup des précédentes (voir [AGENTS.md](../../AGENTS.md)).

## Organisation

| Chemin                                  | Contenu                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `layout.tsx`, `globals.css`, `fonts.ts` | Document HTML, design system HUD, polices servies localement                                     |
| `manifest.ts`                           | Manifeste PWA (installation sur l'écran d'accueil de l'iPhone)                                   |
| `(public)/`                             | Pages sans session : `/connexion`, `/installation`                                               |
| `(owner)/`                              | Pages privées, avec la coquille du cockpit (en-tête, ⌘K, navigation)                             |
| `(owner)/page.tsx`                      | Cockpit v0                                                                                       |
| `(owner)/journal`                       | Journal d'événements et journal d'audit                                                          |
| `(owner)/connecteurs`                   | Centre des connecteurs                                                                           |
| `(owner)/elements/[id]`                 | Fiche d'un élément et ses liens                                                                  |
| `(owner)/reglages/*`                    | Sécurité, contextes, modules, notifications                                                      |
| `api/`                                  | Routes API (liste dans [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#parcours-dune-requête)) |

Les groupes `(public)` et `(owner)` n'apparaissent pas dans les adresses.

## Règles

- Chaque page privée appelle `requireOwnerPage()` **elle-même** (la mise en page n'est pas une barrière). Seule la page Sécurité accepte une sécurité incomplète.
- Toutes les pages et routes sont dynamiques (`export const dynamic = "force-dynamic"` là où Next.js pourrait pré-rendre) : données personnelles et CSP à nonce par requête.
- Les routes qui modifient quelque chose appellent `assertSameOrigin`.
- Adresses en français (`/reglages/securite`), code en anglais.
- Un `h1` par page.
