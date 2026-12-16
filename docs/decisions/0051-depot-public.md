# 0051 — Le dépôt de code est public

- **Date** : 2026-12-16
- **Statut** : Acceptée
- **Lot** : 14 (exploitation)
- **Décision d'Alex** : rendre le dépôt public le 16/12/2026, quand le quota gratuit de minutes GitHub Actions d'un dépôt privé a été épuisé

## Contexte

Le plan gratuit de GitHub donne environ 2 000 minutes de CI par mois à un dépôt privé ; elles ont été épuisées le 16/12/2026 et les contrôles ne démarraient plus. Payer un plafond plus haut aurait pesé sur le budget de 10 € par mois. Un dépôt public a ses minutes de CI gratuites.

## Décision

- Le **code** et la **documentation** (dont le Masterplan, les ADR et les runbooks) sont publics.
- Ne sont **jamais** dans le dépôt, public ou non : les secrets (`deploy/secrets/`, `.env`, `.env.local`), les données (base, sauvegardes, fichiers), l'adresse Tailscale réelle, des données personnelles réelles dans le code ou les tests (règle d'AGENTS.md, exemples en `example.test`).
- La sécurité de SYLAS ne repose pas sur le secret du code : accès par Tailscale seulement, passkey et second facteur, secrets hors du dépôt, champs sensibles chiffrés ([SECURITE.md](../SECURITE.md)).
- Une faille se signale en privé (« Report a vulnerability » de l'onglet Security), jamais dans une issue publique.

## Vérifié le 16/12/2026

Tout l'historique (222 commits) a été parcouru à la recherche de clés (Anthropic, GitHub, Google, AWS, Tailscale, jetons de SYLAS, clés privées) : seules des fausses clés de test apparaissent. Une adresse e-mail d'Alex figure comme auteur d'un commit du 1/11/2026 (métadonnée Git) ; réécrire l'historique pour l'effacer casserait toutes les branches, ce n'est pas fait.

## À régler par Alex dans GitHub (gratuit pour un dépôt public)

- Settings › Code security : **Secret scanning** et **Push protection** (refuse un push qui contient une clé), **Private vulnerability reporting**, **Dependabot alerts**.
- Paramètres du compte › Emails : « Keep my email addresses private » et « Block command line pushes that expose my email ».

## Conséquences

- La CI ne coûte plus rien ; ses filtres restent pour des retours plus rapides ([mises-a-jour.md](../runbooks/mises-a-jour.md#quand-la-ci-ne-démarre-pas)).
- N'importe qui peut lire comment SYLAS est construit et protégé. Une pull request venue d'un inconnu tourne sans aucun secret (la CI n'en utilise pas) et n'est jamais fusionnée sans relecture.
- Les cloneurs (`git pull` sur le Mac, le serveur, le NAS) n'ont plus besoin de jeton.

## Alternatives écartées

- **Payer les minutes** : dépense hors budget, pour un bénéfice que le dépôt public donne gratuitement.
- **Rester privé et réduire la CI** : fait aussi (filtres), mais quelques pull requests par jour suffisaient à épuiser le quota.
