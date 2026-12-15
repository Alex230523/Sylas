# CLAUDE.md

Les règles du projet sont dans AGENTS.md (partagé avec les autres agents de code) :

@AGENTS.md

Rappels pour Claude Code :

- Le fichier directeur est [docs/MASTERPLAN.md](docs/MASTERPLAN.md) : budget de 10 € par mois IA comprise, décisions d'Alex, prochains lots.
- Vérifier son travail avec les commandes de la section « Définition de « terminé » » avant de dire qu'une tâche est finie.
- PostgreSQL local : `npm run db:local` (embarqué) ou `docker compose up -d` (Docker) ; les tests d'intégration créent leurs propres bases jetables.
- Tests de bout en bout sans téléchargement de navigateur possible : `SYLAS_E2E_CHROME=/chemin/vers/chrome npm run test:e2e`.
