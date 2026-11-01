# SYLAS

Plateforme de gestion personnelle d'Alex : agenda, tâches, mails triés par l'IA, CRM, santé, finances, sport, voyages, Homestead… réunis dans **une seule base** et un cockpit façon salle de contrôle. SYLAS tourne sur le NAS d'Alex, en Docker, et n'est joignable **que par Tailscale** : aucun port ouvert sur Internet.

> **État : lot 00 « Socle et sécurité » et lot 01 « Agenda et tâches » en recette.** Agenda synchronisé dans les deux sens avec Apple Calendar, tâches avec urgence calculée et saisie rapide en français, cockpit du jour. Les autres modules (mails, CRM, finances…) arrivent lot par lot, chacun après la recette du précédent. Feuille de route : [docs/lots](docs/lots/README.md).

| Principe                          | En pratique                                                                                                                                                           |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Même stack que Powerchair Manager | Next.js 16, React 19, TypeScript strict, PostgreSQL 18 sans ORM, Better Auth, Zod, Vitest, Playwright ([ADR 0001](docs/decisions/0001-stack-et-methode.md))           |
| Un cœur indépendant du framework  | La logique vit en TypeScript pur dans `src/lib`, `src/connectors`… ; Next.js n'est qu'une couche d'écrans ([ADR 0002](docs/decisions/0002-coeur-independant.md))      |
| Tout est relié                    | Chaque élément (tâche, mail, personne, transaction…) peut être lié à n'importe quel autre et porte un contexte ([ADR 0004](docs/decisions/0004-elements-et-liens.md)) |
| Rien n'est exposé                 | Tailscale + Caddy sur le NAS, passkey + TOTP, sessions courtes ([docs/SECURITE.md](docs/SECURITE.md))                                                                 |
| L'IA propose, Alex valide         | Toute action qui sort de SYLAS attend un clic ; tout est tracé dans le journal d'audit                                                                                |
| Sauvegardes testées               | Dump nocturne chiffré vers une Storage Box, test de restauration automatique chaque mois ([ADR 0010](docs/decisions/0010-sauvegardes.md))                             |

## Démarrer en local (5 minutes)

Prérequis : Node.js 22 (`.nvmrc`), npm 10. Docker est facultatif.

```bash
npm ci
cp .env.example .env.local
npm run keys:generate          # copier les valeurs affichées dans .env.local
npm run db:local               # PostgreSQL 18 embarqué (laisser tourner dans un terminal)
npm run db:migrate             # dans un autre terminal
npm run demo:seed              # facultatif : éléments fictifs pour essayer ⌘K et les liens
npm run dev                    # http://localhost:3000 → écran d'installation
```

L'écran d'installation demande le `SYLAS_SETUP_TOKEN` de `.env.local`, crée le compte, puis exige une **passkey et le second facteur TOTP** avant d'ouvrir le cockpit. Pas à pas détaillé, Docker et dépannage : [docs/GUIDE-LOCAL.md](docs/GUIDE-LOCAL.md).

## Commandes

| Commande                                              | Rôle                                                                                                                  |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                         | Serveur de développement sur http://localhost:3000                                                                    |
| `npm run build` / `npm start`                         | Construction de production puis serveur autonome (le même que l'image Docker)                                         |
| `npm run worker`                                      | Worker : santé du système, connecteurs, envoi vers Apple Calendar, automatisations, notifications push                |
| `npm run check`                                       | Lint + mise en forme + types + tests unitaires (à lancer avant chaque commit)                                         |
| `npm run test:integration`                            | Tests contre un vrai PostgreSQL 18 (une base jetable par fichier)                                                     |
| `npm run test:e2e`                                    | Parcours complet dans Chrome : installation, TOTP, passkey virtuelle, ⌘K, reconnexions, tâches, agenda, Raccourci iOS |
| `npm run db:local`                                    | PostgreSQL 18 embarqué pour le développement (sans Docker)                                                            |
| `npm run db:migrate` / `db:status` / `db:new <sujet>` | Migrations SQL : appliquer, état, nouvelle migration                                                                  |
| `npm run db:check-auth`                               | Vérifie que le schéma correspond à ce qu'attend Better Auth                                                           |
| `npm run demo:seed`                                   | Données fictives, dont un agenda et des tâches de démonstration (refusé en production)                                |
| `npm run import:notion -- …`                          | Import des tâches de Notion, en lecture seule ([runbook](docs/runbooks/importer-depuis-notion.md))                    |
| `npm run keys:generate`                               | Secrets neufs (`-- --files deploy/secrets` pour le NAS)                                                               |
| `npm run owner:status`                                | État du compte : second facteur, passkeys, sessions, dernières connexions                                             |
| `npm run owner:recovery`                              | Accès d'urgence depuis la console du NAS ([runbook](docs/runbooks/acces-d-urgence.md))                                |

## Où est quoi

```
src/
├── app/            Pages et routes API Next.js (minces : elles appellent le cœur)
├── components/     Interface React (design system HUD)
├── server/         Colle entre Next.js et le cœur : session, runtime, outils HTTP
├── proxy.ts        Politique de sécurité du contenu (nonce par requête)
├── lib/            Le socle, sans Next.js : base, auth, chiffrement, éléments, liens,
│                   journal d'événements, audit, recherche, notifications, santé
├── connectors/     Connecteurs : Apple Calendar (deux sens), Powerchair Manager, import Notion
├── domains/        Modules métier, un dossier par module : tasks/, calendar/ (lot 1)
├── automations/    Ce qui relie deux modules (préparation des événements, créneaux) ; moteur au lot 2
└── ai/             Prompts versionnés et outils de Claude (lot 2)
db/migrations/      SQL numérotés, jamais modifiés après application
scripts/            Worker, migrations, outils d'exploitation
tests/              Unitaires, intégration (PostgreSQL), bout en bout (Playwright)
deploy/             Docker Compose du NAS, Caddy, sauvegardes restic
docs/               Cahier des charges, lots, recette, décisions (ADR), runbooks
mcp/                Serveur MCP pour Claude Desktop / Claude Code (prévu)
```

Chaque dossier a son `README.md` qui explique son rôle et ses règles. Point d'entrée de la documentation : [docs/README.md](docs/README.md).

## Mettre SYLAS sur le NAS

Tout est décrit pas à pas dans [docs/runbooks/installer-sur-le-nas.md](docs/runbooks/installer-sur-le-nas.md) : Tailscale, secrets, premier démarrage, installation du compte depuis l'iPhone, sauvegardes vers la Storage Box et premier test de restauration.

## Contribuer

Méthode Powerchair Manager : un lot = une branche = une pull request, validée par la CI puis par la recette d'Alex. Conventions, définition de « terminé » et ajout d'un module, d'une migration ou d'un connecteur : [CONTRIBUTING.md](CONTRIBUTING.md). Règles pour les agents de code : [AGENTS.md](AGENTS.md).
