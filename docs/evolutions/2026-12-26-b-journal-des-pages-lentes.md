# Réglages › Système : le journal des pages lentes

- **Date** : 26 décembre 2026
- **Branche** : `claude/journal-pages-lentes`, partie de `main` à `74cbd68`
- **Demande d'Alex** : « après avoir cliqué sur plusieurs onglets, il y a un ralentissement très fort » (Safari sur le Mac, à la maison, après Mails, Messages ou Aujourd'hui). Non reproduit sur la machine de test (mesures dans le suivi de l'audit de vitesse) ; Alex a dit oui à un journal pour avoir les faits la prochaine fois. **Aucune migration.**

## Ce qui change

- **Réglages › Système › Pages lentes** : chaque réponse du serveur de plus d'une seconde, les plus récentes d'abord (150 gardées, 40 affichées) : quand, l'adresse, le type (chargement complet, clic, préchargement, action), la durée, les requêtes SQL (nombre et durée cumulée), l'attente d'une connexion à la base, le plus long blocage du serveur pendant la réponse, le nombre de réponses déjà en cours, et une piste (« attente d'une connexion », « serveur bloqué par un calcul », « requêtes lentes », « hors de la base »…).
- Le panneau dit aussi combien de réponses ont été mesurées depuis le démarrage. **S'il n'y a aucune réponse lente alors que SYLAS rame, le temps se perd dans le navigateur ou sur le réseau, pas sur le serveur.**
- **Aucun contenu** : l'adresse est gardée sans ses paramètres (une recherche y est écrite) et sans ses identifiants (remplacés par « … »). Ni titre, ni valeur. **En mémoire seulement** : rien en base, rien dans les logs, tout repart de zéro au redémarrage du serveur web.
- Les fichiers statiques et `/api/health` ne sont pas mesurés. Le worker n'est pas concerné.

## Comment c'est fait

- `src/instrumentation.ts` (`register`, appelé une fois par Next au démarrage) pose un chronomètre sur l'arrivée des requêtes du serveur HTTP de Node : Next ne donne pas de point d'entrée autour d'une requête entière.
- `src/server/slow-requests.ts` : le chronomètre, le contexte par réponse (`AsyncLocalStorage`), et `timePool`, qui compte les requêtes du pool web et l'attente d'une connexion. Une erreur du journal ne casse jamais une réponse.
- `src/lib/diagnostics/slow-requests.ts` : la partie pure (adresse gardée, type, seuil, tampon borné, piste).
- `src/server/runtime.ts` : le pool web passe par `timePool`.

## Tests

- Unitaire : `tests/unit/pages-lentes.test.ts` (5 : adresse sans paramètres ni identifiants, ce qui n'est pas mesuré, types, tampon borné, pistes) ; `tests/unit/pages-lentes-serveur.test.ts` (2 : une vraie requête HTTP et un faux pool, requêtes et attente attribuées à la bonne réponse parmi des réponses simultanées ; rien compté hors d'une réponse).
- Bout en bout : `tests/e2e/socle.spec.ts` (le panneau existe et compte des réponses dans le serveur construit).

## Limites

- Mesure le serveur seulement : un onglet Safari qui rame avec un serveur rapide n'y laisse aucune trace (et c'est alors l'information).
- La durée va de l'arrivée de la requête à la fin de l'envoi : une connexion lente du navigateur l'allonge.
- « Serveur bloqué » est le plus long retard d'un minuteur de 100 ms : il dit que le processus a été retenu, pas par quoi.
- Le coût du chronomètre n'a pas été mesuré à part ; il se limite à deux horloges et un compteur par requête.
