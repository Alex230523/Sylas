# `src/components` — interface React

Composants de l'interface, dans le style HUD décrit dans [docs/DESIGN.md](../../docs/DESIGN.md). Composants serveur par défaut ; `"use client"` seulement pour l'interactif.

| Dossier / fichier                         | Rôle                                                                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hud.tsx`                                 | Briques du design system : `Panel`, `StatusDot`, `ContextChip`, `Orb`, `Empty`                                                                                           |
| `format.ts`                               | Dates et durées en français (fuseau Europe/Brussels), salutation                                                                                                         |
| `forms.ts`                                | `submitHandler` : envoi de formulaire qui garde les champs en cas d'erreur                                                                                               |
| `use-api.ts`                              | Appels aux routes API depuis le navigateur, messages d'erreur en français                                                                                                |
| `use-action.tsx`                          | `useAction` (occupé, erreur, confirmation, rafraîchissement) et `Feedback` (alert / status)                                                                              |
| `tasks/`                                  | Lot 1 : saisie rapide avec aperçu, liste de tâches (cocher, trier, glisser), fiche, projets                                                                              |
| `calendar/`                               | Lot 1 : semaine et liste par jour, glisser-déposer, formulaires d'événement, mise en page pure                                                                           |
| `mail/`                                   | Lot 2 : liste de mails, corps HTML en iframe isolée, actions, correction du tri, réponse, colis                                                                          |
| `assistant/`                              | Lot 2 : chat avec la voix du navigateur et l'orbe, carte de proposition (Valider / Refuser)                                                                              |
| `automations/`                            | Lot 2 : interrupteur, Tester, Lancer maintenant, horaire, nouvelle règle « quand… alors… »                                                                               |
| `hub/`                                    | Lot 2 : « Fermer dans l'app », suivi d'une demande reçue par mail                                                                                                        |
| `crm/`, `health/`, `documents/`           | Lot 3 : fiches et formulaires du CRM, de la santé (zone protégée, « C'est pris ») et des documents (coffre, Paperless)                                                   |
| `finances/`                               | Lot 4 : tableau des transactions (classer, accepter, annuler), avance, graphique du patrimoine (réticule, clavier, tableau des valeurs), réglages d'Actual en deux temps |
| `auth/`                                   | Client Better Auth, écran de connexion, formulaire d'installation                                                                                                        |
| `shell/`                                  | Coquille : palette ⌘K, navigation, horloge                                                                                                                               |
| `settings/`                               | Réglages : sécurité, contextes, modules, notifications ; agenda, tâches, Raccourcis iOS (lot 1) ; mails, IA, méga hub (lot 2)                                            |
| `connectors/`, `items/`, `notifications/` | Actions des pages connecteurs, liens d'un élément, notifications                                                                                                         |

## Règles

- Jamais de logique métier ni d'accès à la base : les données arrivent des pages serveur ou des routes API.
- Formulaires : `onSubmit={submitHandler(fn)}`, jamais `action={fn}` (React 19 viderait les champs après une erreur).
- Couleurs et espacements par les jetons de `globals.css`, jamais en dur.
- Accessibilité : libellés reliés aux champs, rôles ARIA justes (`role="alert"` pour une erreur, `role="status"` pour une confirmation), cibles de 44 px (24 px au moins pour un lien seul dans une ligne).
- Ce que le navigateur sait faire (dictée, synthèse vocale) ou garde (préférences) se lit avec `useSyncExternalStore` (valeur « non » au rendu serveur), jamais par un `setState` dans un effet.
- Un composant client peut importer une fonction **pure** de `src/lib` (ex. `describeUserAgent` de `src/lib/auth/devices.ts`), jamais un module qui importe, même indirectement, la base ou un secret (le build échouerait, et ce serait une fuite).
