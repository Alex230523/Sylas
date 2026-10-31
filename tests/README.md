# `tests`

| Dossier        | Commande                   | Base de données                                                         | Contenu                                                                                                                                                                                                |
| -------------- | -------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unit/`        | `npm test`                 | Non                                                                     | Configuration, chiffrement, catalogues, planificateur, journal technique, CSP, outils HTTP, QR, migrations (fichiers), TOTP                                                                            |
| `integration/` | `npm run test:integration` | Oui : une base jetable `sylas_<sujet>_…` par fichier, supprimée ensuite | Migrations, journal sans trou, audit en ajout seul, éléments, liens, recherche française, sécurité du compte (Better Auth réel), notifications et push, santé du système, connecteurs, accès d'urgence |
| `e2e/`         | `npm run test:e2e`         | Oui : base jetable `sylas_e2e_…`                                        | Parcours complet dans Chrome avec un authentificateur WebAuthn virtuel, et contrôles axe (WCAG 2.2 AA)                                                                                                 |
| `support/`     |                            |                                                                         | Bases jetables, codes TOTP (RFC 6238), réglages et lanceur des tests de bout en bout, remplaçant de `server-only`                                                                                      |

Les tests ne touchent **jamais** aux données de développement : `DATABASE_URL` ne sert qu'à créer et supprimer des bases jetables. L'utilisateur PostgreSQL doit pouvoir créer des bases (c'est le cas avec `npm run db:local`, `docker compose up -d` et la CI).

## Lancer

```bash
npm run check                                   # lint + types + unitaires
npm run test:integration                        # PostgreSQL local démarré
npm run test:e2e                                # construit SYLAS dans .next-e2e puis lance Chrome
SYLAS_E2E_SKIP_BUILD=1 npm run test:e2e         # relance sans reconstruire
SYLAS_E2E_CHROME=/usr/bin/google-chrome npm run test:e2e   # Chrome déjà installé (réseau filtré)
npm run test:e2e -- --headed                    # voir le navigateur
```

## Le parcours de bout en bout (`e2e/socle.spec.ts`)

1. Sans compte, toute page mène à l'installation (axe).
2. L'installation refuse un mauvais jeton (les champs restent remplis), puis crée le compte ; le cockpit reste fermé.
3. Activation du TOTP : QR code, 10 codes de récupération, code calculé à partir du secret.
4. Ajout d'une passkey (authentificateur virtuel) : le cockpit s'ouvre, ses panneaux s'affichent (axe).
5. Palette ⌘K : ouvrir une page au clavier, retrouver « Réunion budget Tigerstorm » en tapant « reunion ».
6. Déconnexion puis reconnexion par passkey, sans email ni mot de passe.
7. Reconnexion par mot de passe : aucune session tant que le code TOTP n'est pas saisi.
8. Installation fermée (409), inscription publique coupée (404), requête d'un autre site refusée (403), santé publique sans donnée, en-têtes de sécurité.

## Écrire un test

- **Unitaire** pour toute fonction pure ; **intégration** dès qu'il y a du SQL ; **bout en bout** pour un parcours qu'Alex fera vraiment.
- Données fictives uniquement (`example.test`, noms inventés).
- Un test d'intégration crée sa base dans `beforeAll` avec `createTestDatabase("sujet")` et la supprime dans `afterAll`.
- Tester aussi les refus (mauvais jeton, contexte inconnu, lien vers soi-même…), pas seulement le cas qui marche.
