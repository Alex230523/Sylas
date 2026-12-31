# 31 décembre 2026 (g) — Tests de bout en bout : plus d'échec parce que minuit passe pendant la suite

Demande d'Alex : « occupe-toi des échecs » (30/12), point validé le 31/12. Limite notée dans la note (k) du 30/12 : treize fichiers de tests calculent « aujourd'hui » une fois au départ, alors que le serveur le recalcule à chaque page. Un passage qui traverse minuit (heure de Bruxelles) échouait sans défaut réel (`lot-14b`, « plan 27 », vu à 23 h 59).

## Ce qui change

- Le lanceur (`npm run test:e2e`, `tests/support/e2e-run.ts`) regarde l'heure avant de commencer : si minuit tombe dans les 55 minutes, il attend minuit passé de deux minutes, et le dit. Un seul endroit, aucun fichier de test réécrit.
- `SYLAS_E2E_SANS_ATTENTE=1` lance tout de suite (rejouer un seul parcours à la main).
- CI : la limite du travail « Bout en bout » passe de 45 à 105 minutes, pour couvrir cette attente.

## Ce que cela ne règle pas

- Un parcours plus long que 55 minutes sur une machine très lente peut encore traverser minuit.
- Les tests d'intégration ne sont pas concernés par ce changement (ils durent six minutes ; ceux qui dépendaient de l'heure ont déjà été corrigés un par un).

## Vérifié

- Unitaires : `tests/unit/e2e-minuit.test.ts` (journée, heure avant minuit, heure d'été, suite courte).
- Le lanceur lui-même n'a pas été essayé à 23 h 30 : l'attente réelle n'a pas été observée.
